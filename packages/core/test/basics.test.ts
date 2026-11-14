import { createHash, randomBytes as nodeRandom } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { bytesToUtf8, fromBase64, toBase64, utf8ToBytes } from '../src/bytes';
import { hashingTee, sha256Hex, sha256Stream } from '../src/hash';
import { guessKind, isVideo, mediaTypeFor } from '../src/model';
import { caseFolderName, dedupeNames, evidenceFileName, localDate, slugifyTitle } from '../src/naming';
import { defaultRules, parseRules } from '../src/rules';
import { checkSize, formatBytes } from '../src/size';

function* chunked(data: Uint8Array, sizes: number[]) {
  let o = 0;
  let i = 0;
  while (o < data.length) {
    const n = sizes[i++ % sizes.length]!;
    yield data.subarray(o, o + n);
    o += n;
  }
}

describe('hashing', () => {
  test('sha256Hex matches node:crypto', () => {
    const data = new TextEncoder().encode('hello');
    expect(sha256Hex(data)).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  });

  test('streaming hash is independent of chunk boundaries', async () => {
    const data = new Uint8Array(nodeRandom(3_000_017));
    const expected = createHash('sha256').update(data).digest('hex');
    for (const sizes of [[1], [7, 65536, 13], [1 << 20], [3_000_017]]) {
      const res = await sha256Stream(chunked(data, sizes));
      expect(res).toEqual({ hex: expected, size: data.length });
    }
  });

  test('streams a large input without holding it in memory', async () => {
    const chunk = new Uint8Array(1 << 20).fill(0x61);
    const total = 64;
    async function* gen() {
      for (let i = 0; i < total; i++) yield chunk;
    }
    const node = createHash('sha256');
    for (let i = 0; i < total; i++) node.update(chunk);
    const res = await sha256Stream(gen());
    expect(res.hex).toBe(node.digest('hex'));
    expect(res.size).toBe(total << 20);
  });

  test('hashingTee passes bytes through and hashes them', async () => {
    const data = new Uint8Array(nodeRandom(100_000));
    const tee = hashingTee(chunked(data, [999]));
    const out: Uint8Array[] = [];
    for await (const c of tee.stream) out.push(c);
    expect(Buffer.concat(out).equals(Buffer.from(data))).toBe(true);
    expect(tee.result().hex).toBe(createHash('sha256').update(data).digest('hex'));
  });

  test('utf8 helpers match TextEncoder/TextDecoder', () => {
    for (const s of ['', 'abc', 'Café — “quotes”', '日本語', '😀 emoji', 'line\nbreak']) {
      const enc = utf8ToBytes(s);
      expect(Buffer.from(enc).equals(Buffer.from(new TextEncoder().encode(s)))).toBe(true);
      expect(bytesToUtf8(enc)).toBe(s);
    }
    expect(bytesToUtf8(Uint8Array.of(0xff, 0x41))).toBe('�A');
  });

  test('base64 round trip matches Buffer', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 100, 1001]) {
      const b = new Uint8Array(nodeRandom(n));
      expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'));
      expect(Buffer.from(fromBase64(toBase64(b))).equals(Buffer.from(b))).toBe(true);
    }
  });
});

describe('file naming', () => {
  test('matches the RTB example style', () => {
    expect(slugifyTitle('living room carpet stain')).toBe('Living-room-carpet-stain');
    expect(slugifyTitle("  Landlord's text — re: heat!! ")).toBe('Landlords-text-re-heat');
    expect(slugifyTitle('Café façade')).toBe('Cafe-facade');
    expect(slugifyTitle('***')).toBe('Evidence');
  });

  test('builds seq-title-date names in the case time zone', () => {
    // 2023-02-03 05:00 UTC is still 2023-02-02 in Vancouver.
    const name = evidenceFileName(
      { seq: 1, title: 'Living room carpet stain', capturedAt: '2023-02-03T05:00:00Z', extension: 'JPG' },
      defaultRules,
      'America/Vancouver',
    );
    expect(name).toBe('01-Living-room-carpet-stain-2023-02-02.jpg');
    expect(localDate('2023-02-03T05:00:00Z', 'UTC')).toBe('2023-02-03');
  });

  test('respects a custom pattern and trims long titles', () => {
    const rules = parseRules({ ...defaultRules, fileName: { pattern: '{title}-{date}', seqPad: 2, maxLength: 40 } });
    const name = evidenceFileName(
      { seq: 3, title: 'A very long description of mould growing behind the bathroom vanity', capturedAt: '2024-05-01T12:00:00Z', extension: '.mp4', part: { part: 2, of: 3 } },
      rules,
      'America/Vancouver',
    );
    expect(name.length).toBeLessThanOrEqual(40);
    expect(name).toMatch(/^A-very-long[\w-]*-2024-05-01-part2of3\.mp4$/);
  });

  test('separators are trimmed and collapsed; bad dates are refused', () => {
    expect(slugifyTitle('--Water  --  leak!!--')).toBe('Water-leak');
    expect(slugifyTitle('a / b')).toBe('A-b');
    expect(() => localDate('not a date', 'UTC')).toThrow(/Invalid date/);
    expect(caseFolderName('Heat Not Working')).toBe('heat-not-working');
    expect(caseFolderName('x'.repeat(100))).toHaveLength(60);
  });

  test('dedupes clashing names', () => {
    expect(dedupeNames(['a.jpg', 'A.jpg', 'b.jpg', 'a.jpg'])).toEqual(['a.jpg', 'A-2.jpg', 'b.jpg', 'a-3.jpg']);
  });
});

describe('size checks and rules', () => {
  test('uses the video limit only for video', () => {
    const photo = checkSize({ mediaType: 'image/jpeg', size: 10_000_001 }, defaultRules);
    expect(photo).toMatchObject({ ok: false, limit: 10_000_000, isVideo: false, partsNeeded: 2 });
    const video = checkSize({ mediaType: 'video/mp4', size: 150_000_000 }, defaultRules);
    expect(video).toMatchObject({ ok: true, limit: 200_000_000, isVideo: true });
    const byExt = checkSize({ mediaType: 'application/octet-stream', originalName: 'clip.MOV', size: 450_000_000 }, defaultRules);
    expect(byExt).toMatchObject({ ok: false, isVideo: true, partsNeeded: 3 });
    expect(formatBytes(10_000_000)).toBe('10.0 MB');
  });

  test('rules file is versioned and validated', () => {
    expect(defaultRules.version).toBe('2026.2');
    expect(() => parseRules({ id: 'x' })).toThrow(/Invalid RTB rules file/);
  });

  test('guesses kinds and media types', () => {
    expect(guessKind('IMG_0001.HEIC')).toBe('photo');
    expect(guessKind('Screenshot_20240101.png')).toBe('screenshot');
    expect(guessKind('call.m4a')).toBe('audio');
    expect(guessKind('walkthrough.mov')).toBe('video');
    expect(guessKind('lease.pdf')).toBe('document');
    expect(guessKind('listing.url')).toBe('link');
    expect(mediaTypeFor('a.jpeg')).toBe('image/jpeg');
    expect(isVideo({ mediaType: 'video/mp4' })).toBe(true);
  });
});
