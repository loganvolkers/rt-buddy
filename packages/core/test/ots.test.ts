import { createRequire } from 'node:module';
import { describe, expect, test } from 'vitest';
import { bytesToHex, hexToBytes } from '../src/bytes';
import {
  DEFAULT_OTS_CONFIG,
  DetachedTimestampFile,
  FakeCalendarNetwork,
  OtsFormatError,
  OtsSubmitError,
  type OtsConfig,
  otsStamp,
  otsUpgrade,
  otsVerifyLocal,
  verifyBitcoinClaims,
} from '../src/ots';
import { sha256Bytes } from '../src/hash';

// The reference JavaScript implementation, used only as a test oracle.
const require = createRequire(import.meta.url);
const RefOTS = require('opentimestamps');

const CALS = ['https://cal-a.test', 'https://cal-b.test', 'https://cal-c.test'];
const cfg: OtsConfig = { ...DEFAULT_OTS_CONFIG, calendars: CALS, upgradeWhitelist: CALS, timeoutMs: 1000 };

function digestOf(s: string) {
  return sha256Bytes(new TextEncoder().encode(s));
}

describe('OpenTimestamps format', () => {
  test('a pending proof matches the reference serializer byte for byte', () => {
    const digest = digestOf('hello');
    const ours = DetachedTimestampFile.fromDigest(digest);
    const tip = ours.timestamp.add({ name: 'append', arg: new Uint8Array(16).fill(7) }).add({ name: 'sha256' });
    tip.addAttestation({ type: 'pending', uri: 'https://alice.btc.calendar.opentimestamps.org' });

    const ref = RefOTS.DetachedTimestampFile.fromHash(new RefOTS.Ops.OpSHA256(), Array.from(digest));
    let t = ref.timestamp.add(new RefOTS.Ops.OpAppend(Array.from(new Uint8Array(16).fill(7))));
    t = t.add(new RefOTS.Ops.OpSHA256());
    t.attestations.push(new RefOTS.Notary.PendingAttestation('https://alice.btc.calendar.opentimestamps.org'));

    expect(bytesToHex(ours.toBytes())).toBe(Buffer.from(ref.serializeToBytes()).toString('hex'));
  });

  test('multi-calendar, upgraded proofs parse identically in the reference library', async () => {
    const net = new FakeCalendarNetwork(CALS);
    const digest = digestOf('evidence');
    const { proof } = await otsStamp(digest, net.fetch, cfg);
    net.mine();
    await otsUpgrade(proof, net.fetch, cfg);
    const bytes = proof.toBytes();

    const ref = RefOTS.DetachedTimestampFile.deserialize(Array.from(bytes));
    expect(Buffer.from(ref.serializeToBytes()).toString('hex')).toBe(bytesToHex(bytes));
    const info: string = RefOTS.info(ref);
    expect(info).toContain('BitcoinBlockHeaderAttestation(900001)');

    // And our parser round-trips its own output.
    expect(bytesToHex(DetachedTimestampFile.fromBytes(bytes).toBytes())).toBe(bytesToHex(bytes));
  });

  test('parses proofs written by the reference library', () => {
    const ref = RefOTS.DetachedTimestampFile.fromHash(new RefOTS.Ops.OpSHA256(), Array.from(digestOf('x')));
    let t = ref.timestamp.add(new RefOTS.Ops.OpPrepend([1, 2, 3]));
    t = t.add(new RefOTS.Ops.OpSHA256());
    t.attestations.push(new RefOTS.Notary.BitcoinBlockHeaderAttestation(123456));
    const parsed = DetachedTimestampFile.fromBytes(Uint8Array.from(ref.serializeToBytes()));
    const v = otsVerifyLocal(parsed, digestOf('x'));
    expect(v.digestMatches).toBe(true);
    expect(v.bitcoin).toHaveLength(1);
    expect(v.bitcoin[0]!.height).toBe(123456);
  });

  test('rejects garbage and truncated proofs', () => {
    expect(() => DetachedTimestampFile.fromBytes(new Uint8Array(40))).toThrow(OtsFormatError);
    const net = new FakeCalendarNetwork(CALS);
    return otsStamp(digestOf('y'), net.fetch, cfg).then(({ proof }) => {
      const bytes = proof.toBytes();
      expect(() => DetachedTimestampFile.fromBytes(bytes.subarray(0, bytes.length - 3))).toThrow(OtsFormatError);
    });
  });
});

describe('stamp, upgrade, verify', () => {
  test('stamp sends only a nonce-blinded digest and records each calendar', async () => {
    const net = new FakeCalendarNetwork(CALS);
    const digest = digestOf('photo bytes');
    const res = await otsStamp(digest, net.fetch, cfg);
    expect(res.calendars).toEqual(CALS);
    expect(net.requests).toHaveLength(3);
    for (const r of net.requests) {
      expect(r.method).toBe('POST');
      expect(r.body).toHaveLength(32);
      expect(bytesToHex(r.body!)).not.toBe(bytesToHex(digest));
    }
    const v = otsVerifyLocal(res.proof, digest);
    expect(v.digestMatches).toBe(true);
    expect(v.pendingCalendars).toEqual(CALS);
    expect(v.bitcoin).toEqual([]);
  });

  test('tolerates one calendar being down but not too many', async () => {
    const net = new FakeCalendarNetwork(CALS);
    net.down.add(CALS[0]!);
    const res = await otsStamp(digestOf('a'), net.fetch, cfg);
    expect(res.calendars).toHaveLength(2);
    expect(res.errors[0]!.calendar).toBe(CALS[0]);
    net.down.add(CALS[1]!);
    await expect(otsStamp(digestOf('a'), net.fetch, cfg)).rejects.toBeInstanceOf(OtsSubmitError);
  });

  test('upgrade is a no-op while pending, then adds Bitcoin attestations', async () => {
    const net = new FakeCalendarNetwork(CALS);
    const digest = digestOf('video');
    const { proof } = await otsStamp(digest, net.fetch, cfg);
    const first = await otsUpgrade(proof, net.fetch, cfg);
    expect(first).toMatchObject({ changed: false, complete: false });

    const height = net.mine();
    const second = await otsUpgrade(proof, net.fetch, cfg);
    expect(second).toMatchObject({ changed: true, complete: true });
    const v = otsVerifyLocal(proof, digest);
    expect(v.pendingCalendars).toEqual([]);
    expect(v.bitcoin.map((b) => b.height)).toEqual([height, height, height]);

    const headers = async (h: number) => ({ merkleRoot: net.blocks.get(h)!, time: 1_700_000_000 });
    const checked = await verifyBitcoinClaims(v.bitcoin, headers);
    expect(checked.every((c) => c.ok)).toBe(true);

    // A wrong merkle root fails.
    const bad = await verifyBitcoinClaims(v.bitcoin, async () => ({ merkleRoot: '00'.repeat(32), time: 0 }));
    expect(bad.every((c) => !c.ok)).toBe(true);
  });

  test('never contacts calendars outside the whitelist', async () => {
    const evil = 'https://evil.test';
    const net = new FakeCalendarNetwork([...CALS, evil]);
    const { proof } = await otsStamp(digestOf('z'), net.fetch, { ...cfg, calendars: [...CALS, evil] });
    net.requests.length = 0;
    const res = await otsUpgrade(proof, net.fetch, cfg);
    expect(res.skipped).toEqual([evil]);
    expect(net.requests.some((r) => r.url.startsWith(evil))).toBe(false);
  });

  test('detects a proof for a different file', async () => {
    const net = new FakeCalendarNetwork(CALS);
    const { proof } = await otsStamp(digestOf('one'), net.fetch, cfg);
    expect(otsVerifyLocal(proof, digestOf('two')).digestMatches).toBe(false);
  });

  test('bitcoin merkle root is reported in explorer byte order', () => {
    const msg = hexToBytes('00'.repeat(31) + 'ff');
    const f = DetachedTimestampFile.fromDigest(msg);
    f.timestamp.addAttestation({ type: 'bitcoin', height: 1 });
    expect(otsVerifyLocal(f, msg).bitcoin[0]!.merkleRoot).toBe('ff' + '00'.repeat(31));
  });
});
