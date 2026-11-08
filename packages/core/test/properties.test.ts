import { createRequire } from 'node:module';
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  type Attestation,
  DetachedTimestampFile,
  MemoryFileSystem,
  OtsFormatError,
  Timestamp,
  VaultDecryptError,
  WrongKeyError,
  bytesToUtf8,
  concatBytes,
  decryptStream,
  dedupeNames,
  defaultRules,
  encryptStream,
  evidenceFileName,
  formatTimecode,
  fromBase64,
  openJsonWithKey,
  parseTimecode,
  sealJsonWithKey,
  toBase64,
  unzipTo,
  utf8ToBytes,
  zipEntries,
} from '../src';
import { Reader, Writer } from '../src/ots/codec';

const require = createRequire(import.meta.url);
const RefOTS = require('opentimestamps');

const RUNS = Number(process.env.FC_RUNS ?? 100);
const opts = { numRuns: RUNS };

async function collect(it: AsyncIterable<Uint8Array>) {
  const parts: Uint8Array[] = [];
  for await (const c of it) parts.push(c);
  return concatBytes(...parts);
}

async function* chunks(data: Uint8Array, sizes: number[]) {
  let o = 0;
  let i = 0;
  while (o < data.length) {
    const n = Math.max(1, sizes[i++ % sizes.length]!);
    yield data.subarray(o, o + n);
    o += n;
  }
}

// --- Arbitraries ---------------------------------------------------------------

const bytesArb = (min: number, max: number) => fc.uint8Array({ minLength: min, maxLength: max });

const attestationArb: fc.Arbitrary<Attestation> = fc.oneof(
  fc.webUrl({ validSchemes: ['https'] }).filter((u) => /^[A-Za-z0-9._/:-]+$/.test(u) && u.length < 200).map((uri) => ({ type: 'pending' as const, uri })),
  fc.integer({ min: 0, max: 2_000_000 }).map((height) => ({ type: 'bitcoin' as const, height })),
  fc.integer({ min: 0, max: 2_000_000 }).map((height) => ({ type: 'litecoin' as const, height })),
);

type OpSpec = { op: 'append' | 'prepend'; arg: Uint8Array } | { op: 'sha256' | 'sha1' | 'ripemd160' | 'keccak256' | 'reverse' };
const opArb: fc.Arbitrary<OpSpec> = fc.oneof(
  fc.record({ op: fc.constantFrom('append' as const, 'prepend' as const), arg: bytesArb(1, 40) }),
  fc.record({ op: fc.constantFrom('sha256' as const, 'sha1' as const, 'ripemd160' as const, 'keccak256' as const, 'reverse' as const) }),
);

/** A random proof tree: at each node some attestations and up to 3 child operations. */
interface TreeSpec {
  atts: Attestation[];
  kids: { op: OpSpec; tree: TreeSpec }[];
}
/** Trees at most `depth` levels deep (at most 2^depth nodes), so a run can never blow up. */
function treeArbAt(depth: number): fc.Arbitrary<TreeSpec> {
  return fc.record({
    atts: fc.array(attestationArb, { maxLength: 2 }),
    kids: depth <= 0 ? fc.constant([]) : fc.array(fc.record({ op: opArb, tree: treeArbAt(depth - 1) }), { maxLength: 2 }),
  });
}
const treeArb = treeArbAt(5);

function build(node: Timestamp, spec: TreeSpec): boolean {
  let nonEmpty = false;
  for (const a of spec.atts) {
    node.addAttestation(a);
    nonEmpty = true;
  }
  for (const k of spec.kids) {
    if (node.msg.length > 2000) continue;
    const before = node.ops.size;
    const child = node.add(k.op.op === 'append' || k.op.op === 'prepend' ? { name: k.op.op, arg: k.op.arg } : { name: k.op.op });
    const created = node.ops.size > before;
    if (build(child, k.tree) || !child.isEmpty()) nonEmpty = true;
    else if (created) node.ops.delete([...node.ops.keys()].find((key) => node.ops.get(key)!.stamp === child)!);
  }
  return nonEmpty;
}

// --- Properties ----------------------------------------------------------------

describe('properties: OpenTimestamps', () => {
  test('varuint round-trips every safe integer', () => {
    fc.assert(
      fc.property(fc.maxSafeNat(), (n) => {
        const r = new Reader(new Writer().varuint(n).finish());
        expect(r.varuint()).toBe(n);
        expect(r.atEnd()).toBe(true);
      }),
      opts,
    );
  });

  test('any proof tree serialises, parses back identically, and matches the reference library', () => {
    fc.assert(
      fc.property(bytesArb(32, 32), treeArb, attestationArb, (digest, spec, fallback) => {
        const f = DetachedTimestampFile.fromDigest(digest);
        if (!build(f.timestamp, spec)) f.timestamp.addAttestation(fallback);
        const bytes = f.toBytes();
        expect(DetachedTimestampFile.fromBytes(bytes).toBytes()).toEqual(bytes);
        // The reference library crashes on keccak256, so only compare trees without it.
        if (!JSON.stringify(spec).includes('keccak256')) {
          const ref = RefOTS.DetachedTimestampFile.deserialize(Array.from(bytes));
          expect(Uint8Array.from(ref.serializeToBytes())).toEqual(bytes);
        }
      }),
      { numRuns: Math.min(RUNS, 60) },
    );
  });

  test('truncated proofs are always rejected with a format error', () => {
    fc.assert(
      fc.property(bytesArb(32, 32), fc.array(attestationArb, { minLength: 1, maxLength: 3 }), fc.nat(), (digest, atts, cut) => {
        const f = DetachedTimestampFile.fromDigest(digest);
        const tip = f.timestamp.add({ name: 'append', arg: Uint8Array.of(1, 2, 3) }).add({ name: 'sha256' });
        for (const a of atts) tip.addAttestation(a);
        const bytes = f.toBytes();
        const n = cut % bytes.length;
        expect(() => DetachedTimestampFile.fromBytes(bytes.subarray(0, n))).toThrow(OtsFormatError);
      }),
      opts,
    );
  });

  test('parsing random bytes never crashes with anything but a format error', () => {
    fc.assert(
      fc.property(bytesArb(0, 300), (junk) => {
        try {
          Timestamp.fromBytes(junk, new Uint8Array(32));
        } catch (e) {
          expect(e).toBeInstanceOf(OtsFormatError);
        }
      }),
      opts,
    );
  });
});

describe('properties: encryption', () => {
  const key = new Uint8Array(32).map((_, i) => i * 7);

  test('vault round-trips any data under any chunking', async () => {
    await fc.assert(
      fc.asyncProperty(bytesArb(0, 6000), fc.array(fc.integer({ min: 1, max: 3000 }), { minLength: 1, maxLength: 5 }), fc.integer({ min: 16, max: 2048 }), async (data, sizes, chunk) => {
        const ct = await collect(encryptStream(chunks(data, sizes), key, { chunkSize: chunk }));
        const pt = await collect(decryptStream(chunks(ct, sizes.slice().reverse()), key));
        expect(pt).toEqual(data);
      }),
      opts,
    );
  });

  test('flipping any bit or truncating anywhere is detected', async () => {
    await fc.assert(
      fc.asyncProperty(bytesArb(1, 3000), fc.nat(), fc.integer({ min: 0, max: 7 }), fc.boolean(), async (data, pos, bit, truncate) => {
        const ct = await collect(encryptStream(chunks(data, [999]), key, { chunkSize: 512 }));
        const i = pos % ct.length;
        const bad = truncate ? ct.subarray(0, i) : Uint8Array.from(ct, (b, j) => (j === i ? b ^ (1 << bit) : b));
        await expect(collect(decryptStream(chunks(bad, [700]), key))).rejects.toBeInstanceOf(VaultDecryptError);
      }),
      opts,
    );
  });

  test('sealed JSON round-trips and rejects tampering', () => {
    fc.assert(
      fc.property(fc.jsonValue(), fc.nat(), (value, pos) => {
        const env = sealJsonWithKey(value, key);
        expect(openJsonWithKey(env, key)).toEqual(JSON.parse(JSON.stringify(value)));
        const ct = fromBase64(env.ciphertext);
        const i = pos % ct.length;
        ct[i] = ct[i]! ^ 1;
        expect(() => openJsonWithKey({ ...env, ciphertext: toBase64(ct) }, key)).toThrow(WrongKeyError);
      }),
      opts,
    );
  });
});

describe('properties: text and names', () => {
  test('UTF-8 and base64 helpers match the platform', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme' }), bytesArb(0, 200), (s, b) => {
        expect(utf8ToBytes(s)).toEqual(new TextEncoder().encode(s));
        expect(bytesToUtf8(utf8ToBytes(s))).toBe(s);
        expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'));
        expect(fromBase64(toBase64(b))).toEqual(b);
      }),
      opts,
    );
  });

  test('evidence file names are always safe, descriptive and within the limit', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 999 }),
        fc.string({ unit: 'grapheme', maxLength: 300 }),
        fc.date({ min: new Date('2000-01-01'), max: new Date('2099-12-31'), noInvalidDate: true }),
        fc.constantFrom('.jpg', '.MP4', 'pdf', '.m4a', ''),
        (seq, title, when, ext) => {
          const name = evidenceFileName({ seq, title, capturedAt: when.toISOString(), extension: ext }, defaultRules, 'America/Vancouver');
          expect(name.length).toBeLessThanOrEqual(defaultRules.fileName.maxLength);
          expect(name).toMatch(/^\d{2,3}-[A-Z0-9][A-Za-z0-9-]*-\d{4}-\d{2}-\d{2}(\.[a-z0-9]+)?$/);
        },
      ),
      opts,
    );
  });

  test('deduped names are unique (ignoring case) and keep order', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom('a.jpg', 'A.jpg', 'b.jpg', 'a-2.jpg', 'c'), { maxLength: 20 }), (names) => {
        const out = dedupeNames(names);
        expect(out).toHaveLength(names.length);
        expect(new Set(out.map((n) => n.toLowerCase())).size).toBe(out.length);
        // The first occurrence of each name is kept as is.
        names.forEach((n, i) => {
          if (names.findIndex((m) => m.toLowerCase() === n.toLowerCase()) === i) expect(out[i]).toBe(n);
        });
      }),
      opts,
    );
  });

  test('time codes round-trip', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 36_000 }), (s) => {
        expect(parseTimecode(formatTimecode(s))).toBe(s);
      }),
      opts,
    );
  });
});

describe('properties: zip', () => {
  const segment = fc.stringMatching(/^[A-Za-z0-9 _.()-]{1,20}$/).filter((s) => s !== '.' && s !== '..' && !s.endsWith('.') && s.trim() === s);

  test('any set of files round-trips through zipEntries and unzipTo', async () => {
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(fc.tuple(fc.array(segment, { minLength: 1, maxLength: 3 }), bytesArb(0, 3000)), { maxLength: 6, selector: ([p]) => p[0]!.toLowerCase() }), async (files) => {
        const entries = files.map(([parts, data], i) => ({ name: `f${i}/${parts.join('/')}`, data }));
        const fs = new MemoryFileSystem();
        const zip = await collect(zipEntries(entries.map((e) => ({ name: e.name, open: async function* () { yield e.data; } }))));
        const names = await unzipTo(chunks(zip, [777]), fs, '/out');
        expect(names.sort()).toEqual(entries.map((e) => e.name).sort());
        for (const e of entries) expect(await fs.readFile(`/out/${e.name}`)).toEqual(e.data);
      }),
      { numRuns: Math.min(RUNS, 50) },
    );
  });

  test('paths that escape the folder are always refused', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom('../x', 'a/../../x', '/etc/x', 'C:/x', 'a//b', '..'), async (bad) => {
        const zip = await collect(zipEntries([{ name: bad, open: async function* () { yield Uint8Array.of(1); } }]));
        await expect(unzipTo(chunks(zip, [100]), new MemoryFileSystem(), '/out')).rejects.toThrow(/Unsafe path/);
      }),
      { numRuns: 12 },
    );
  });
});
