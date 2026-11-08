/**
 * Read the capture date from a JPEG's EXIF data. Only needs the first
 * ~128 KB of the file. Returns null when there is no usable date.
 */
export function readExifCaptureDate(head: Uint8Array, fallbackTimeZone: string): Date | null {
  const tags = readExifTags(head);
  if (!tags) return null;
  const dt = tags.dateTimeOriginal ?? tags.dateTime;
  if (!dt) return null;
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(dt);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  if (y < 1990 || mo < 1 || mo > 12) return null;
  const offset = tags.offsetTimeOriginal ?? tags.offsetTime;
  const om = offset ? /^([+-])(\d{2}):(\d{2})$/.exec(offset) : null;
  if (om) {
    const sign = om[1] === '-' ? -1 : 1;
    const mins = sign * (Number(om[2]) * 60 + Number(om[3]));
    return new Date(Date.UTC(y, mo - 1, d, h, mi, s) - mins * 60_000);
  }
  return zonedTimeToUtc(y, mo, d, h, mi, s, fallbackTimeZone);
}

/** Convert a wall-clock time in an IANA zone to a UTC instant. */
export function zonedTimeToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, timeZone: string): Date {
  const asUtc = Date.UTC(y, mo - 1, d, h, mi, s);
  const offsetAt = (t: number) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(new Date(t));
    const g = (k: string) => Number(parts.find((p) => p.type === k)?.value);
    return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - t;
  };
  let t = asUtc - offsetAt(asUtc);
  t = asUtc - offsetAt(t);
  return new Date(t);
}

interface ExifTags {
  dateTime?: string;
  dateTimeOriginal?: string;
  offsetTime?: string;
  offsetTimeOriginal?: string;
}

/**
 * The small preview JPEG that cameras embed in EXIF (IFD1), usually about
 * 160 × 120 pixels and 5–20 KB. Only needs the first ~128 KB of the file.
 * Lets the app show a photo thumbnail without decrypting the whole photo.
 * Returns null when there is none, or it is cut off by the end of `head`.
 */
export function readExifThumbnail(head: Uint8Array): Uint8Array | null {
  const t = findTiff(head);
  if (!t || t.length < 8) return null;
  const le = t[0] === 0x49 && t[1] === 0x49;
  if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return null;
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const u16 = (p: number) => v.getUint16(p, le);
  const u32 = (p: number) => v.getUint32(p, le);
  const ifd0 = u32(4);
  if (ifd0 + 2 > t.length) return null;
  const next = ifd0 + 2 + u16(ifd0) * 12;
  if (next + 4 > t.length) return null;
  const ifd1 = u32(next);
  if (!ifd1 || ifd1 + 2 > t.length) return null;
  let offset = 0;
  let length = 0;
  for (let i = 0; i < u16(ifd1); i++) {
    const e = ifd1 + 2 + i * 12;
    if (e + 12 > t.length) return null;
    const tag = u16(e);
    // LONG values sit in the value field; SHORT ones in its first two bytes.
    const value = u16(e + 2) === 3 ? u16(e + 8) : u32(e + 8);
    if (tag === 0x0201) offset = value;
    if (tag === 0x0202) length = value;
  }
  if (!offset || length < 4 || offset + length > t.length) return null;
  const jpeg = t.subarray(offset, offset + length);
  return jpeg[0] === 0xff && jpeg[1] === 0xd8 ? jpeg.slice() : null;
}

/** The TIFF block inside a JPEG's EXIF (APP1) segment. */
function findTiff(buf: Uint8Array): Uint8Array | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let o = 2;
  while (o + 4 <= buf.length) {
    if (buf[o] !== 0xff) return null;
    const marker = buf[o + 1]!;
    const len = (buf[o + 2]! << 8) | buf[o + 3]!;
    if (marker === 0xe1 && buf[o + 4] === 0x45 && buf[o + 5] === 0x78 && buf[o + 6] === 0x69 && buf[o + 7] === 0x66) {
      return buf.subarray(o + 10, Math.min(buf.length, o + 2 + len));
    }
    if (marker === 0xda || marker === 0xd9) return null; // image data starts; no EXIF
    o += 2 + len;
  }
  return null;
}

function readExifTags(buf: Uint8Array): ExifTags | null {
  const tiff = findTiff(buf);
  return tiff ? parseTiff(tiff) : null;
}

function parseTiff(t: Uint8Array): ExifTags | null {
  if (t.length < 8) return null;
  const le = t[0] === 0x49 && t[1] === 0x49;
  if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return null;
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const u16 = (p: number) => v.getUint16(p, le);
  const u32 = (p: number) => v.getUint32(p, le);
  const out: ExifTags = {};
  const ascii = (count: number, valueOffset: number, entry: number) => {
    const start = count <= 4 ? entry + 8 : valueOffset;
    if (start + count > t.length) return undefined;
    let s = '';
    for (let i = 0; i < count; i++) {
      const c = t[start + i]!;
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const readIfd = (off: number, onTag: (tag: number, count: number, value: number, entry: number) => void) => {
    if (off + 2 > t.length) return;
    const n = u16(off);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      if (e + 12 > t.length) return;
      onTag(u16(e), u32(e + 4), u32(e + 8), e);
    }
  };
  let exifIfd = 0;
  readIfd(u32(4), (tag, count, value, e) => {
    if (tag === 0x0132) out.dateTime = ascii(count, value, e);
    if (tag === 0x8769) exifIfd = value;
  });
  if (exifIfd) {
    readIfd(exifIfd, (tag, count, value, e) => {
      if (tag === 0x9003) out.dateTimeOriginal = ascii(count, value, e);
      if (tag === 0x9010) out.offsetTime = ascii(count, value, e);
      if (tag === 0x9011) out.offsetTimeOriginal = ascii(count, value, e);
    });
  }
  return out;
}
