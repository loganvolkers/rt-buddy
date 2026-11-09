import { describe, expect, test } from 'vitest';
import { readExifCaptureDate, readExifThumbnail, zonedTimeToUtc } from '../src/exif';

/** Build a minimal JPEG with an EXIF block (little-endian TIFF). */
function jpegWithExif(dateTimeOriginal: string, offset?: string): Uint8Array {
  const entries: { tag: number; value: string }[] = [{ tag: 0x9003, value: dateTimeOriginal }];
  if (offset) entries.push({ tag: 0x9011, value: offset });
  const tiff: number[] = [0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0];
  const u16 = (n: number) => [n & 0xff, n >> 8];
  const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24];
  // IFD0 at 8: one entry pointing to the Exif IFD.
  const exifIfdOffset = 8 + 2 + 12 + 4;
  tiff.push(...u16(1), ...u16(0x8769), ...u16(4), ...u32(1), ...u32(exifIfdOffset), ...u32(0));
  // Exif IFD, with string data after it.
  let dataOffset = exifIfdOffset + 2 + entries.length * 12 + 4;
  const data: number[] = [];
  tiff.push(...u16(entries.length));
  for (const e of entries) {
    const bytes = [...e.value].map((c) => c.charCodeAt(0)).concat(0);
    tiff.push(...u16(e.tag), ...u16(2), ...u32(bytes.length), ...u32(dataOffset));
    data.push(...bytes);
    dataOffset += bytes.length;
  }
  tiff.push(...u32(0), ...data);
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = app1.length + 2;
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...app1, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
}

describe('EXIF capture date', () => {
  test('uses the EXIF offset when present', () => {
    expect(readExifCaptureDate(jpegWithExif('2023:02:02 11:00:00', '-08:00'), 'UTC')?.toISOString()).toBe('2023-02-02T19:00:00.000Z');
  });

  test('falls back to the case time zone, including daylight time', () => {
    expect(readExifCaptureDate(jpegWithExif('2023:02:02 11:00:00'), 'America/Vancouver')?.toISOString()).toBe('2023-02-02T19:00:00.000Z');
    expect(readExifCaptureDate(jpegWithExif('2023:07:01 11:00:00'), 'America/Vancouver')?.toISOString()).toBe('2023-07-01T18:00:00.000Z');
  });

  test('returns null for non-JPEG or missing EXIF', () => {
    expect(readExifCaptureDate(new Uint8Array([1, 2, 3]), 'UTC')).toBeNull();
    expect(readExifCaptureDate(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2]), 'UTC')).toBeNull();
    expect(readExifCaptureDate(jpegWithExif('0000:00:00 00:00:00'), 'UTC')).toBeNull();
  });

  test('zonedTimeToUtc', () => {
    expect(zonedTimeToUtc(2024, 3, 10, 12, 0, 0, 'America/Vancouver').toISOString()).toBe('2024-03-10T19:00:00.000Z');
  });
});

/** A JPEG whose EXIF has an IFD1 preview image (`thumb`), in either byte order. */
function jpegWithThumbnail(thumb: number[], opts: { bigEndian?: boolean; shortTypes?: boolean } = {}): Uint8Array {
  const le = !opts.bigEndian;
  const u16 = (n: number) => (le ? [n & 0xff, n >> 8] : [n >> 8, n & 0xff]);
  const u32 = (n: number) => (le ? [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24] : [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
  const value = (n: number) => (opts.shortTypes ? [...u16(3), ...u32(1), ...u16(n), 0, 0] : [...u16(4), ...u32(1), ...u32(n)]);
  const tiff: number[] = [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(0x2a), ...u32(8)];
  // IFD0 at 8 with one dummy entry (Orientation), then the offset of IFD1.
  const ifd1 = 8 + 2 + 12 + 4;
  tiff.push(...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(1), 0, 0, ...u32(ifd1));
  const thumbAt = ifd1 + 2 + 2 * 12 + 4;
  tiff.push(...u16(2), ...u16(0x0201), ...value(thumbAt), ...u16(0x0202), ...value(thumb.length), ...u32(0), ...thumb);
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = app1.length + 2;
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...app1, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
}

describe('EXIF thumbnail', () => {
  const thumb = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9];

  test('reads the embedded preview, little- and big-endian, LONG or SHORT values', () => {
    for (const bigEndian of [false, true]) {
      for (const shortTypes of [false, true]) {
        expect(Array.from(readExifThumbnail(jpegWithThumbnail(thumb, { bigEndian, shortTypes }))!)).toEqual(thumb);
      }
    }
  });

  test('returns null when there is no preview, it is cut off, or it is not a JPEG', () => {
    expect(readExifThumbnail(jpegWithExif('2023:02:02 11:00:00'))).toBeNull();
    expect(readExifThumbnail(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    const full = jpegWithThumbnail(thumb);
    expect(readExifThumbnail(full.subarray(0, full.length - 8))).toBeNull();
    expect(readExifThumbnail(jpegWithThumbnail([1, 2, 3, 4, 5]))).toBeNull();
  });

  test('never throws on random bytes', () => {
    for (let n = 0; n < 500; n++) {
      const junk = Uint8Array.from({ length: 64 }, (_, i) => (i < 2 ? [0xff, 0xd8][i]! : Math.floor(Math.random() * 256)));
      expect(() => readExifThumbnail(junk)).not.toThrow();
    }
  });
});
