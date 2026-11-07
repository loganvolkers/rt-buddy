/**
 * Minimal reader/writer for the OpenTimestamps binary format.
 * Matches python-opentimestamps (the reference implementation) byte for byte.
 */

export class OtsFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OtsFormatError';
  }
}

export class Writer {
  private chunks: Uint8Array[] = [];
  private length = 0;

  bytes(b: Uint8Array): this {
    this.chunks.push(b);
    this.length += b.length;
    return this;
  }

  byte(n: number): this {
    return this.bytes(Uint8Array.of(n & 0xff));
  }

  varuint(n: number): this {
    if (!Number.isSafeInteger(n) || n < 0) throw new OtsFormatError(`varuint out of range: ${n}`);
    if (n === 0) return this.byte(0);
    const out: number[] = [];
    while (n > 0) {
      let b = n & 0x7f;
      n = Math.floor(n / 128);
      if (n > 0) b |= 0x80;
      out.push(b);
    }
    return this.bytes(Uint8Array.from(out));
  }

  varbytes(b: Uint8Array): this {
    return this.varuint(b.length).bytes(b);
  }

  finish(): Uint8Array {
    const out = new Uint8Array(this.length);
    let o = 0;
    for (const c of this.chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }
}

export class Reader {
  pos = 0;
  constructor(private readonly buf: Uint8Array) {}

  bytes(n: number): Uint8Array {
    if (this.pos + n > this.buf.length) throw new OtsFormatError('Unexpected end of proof data');
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }

  byte(): number {
    return this.bytes(1)[0]!;
  }

  varuint(): number {
    let value = 0;
    let shift = 1;
    for (let i = 0; i < 9; i++) {
      const b = this.byte();
      value += (b & 0x7f) * shift;
      if (!(b & 0x80)) {
        if (!Number.isSafeInteger(value)) throw new OtsFormatError('varuint too large');
        return value;
      }
      shift *= 128;
    }
    throw new OtsFormatError('varuint too long');
  }

  varbytes(maxLen: number, minLen = 0): Uint8Array {
    const n = this.varuint();
    if (n > maxLen) throw new OtsFormatError(`varbytes length ${n} exceeds ${maxLen}`);
    if (n < minLen) throw new OtsFormatError(`varbytes length ${n} below ${minLen}`);
    return this.bytes(n);
  }

  atEnd(): boolean {
    return this.pos >= this.buf.length;
  }
}

export function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  }
  return a.length - b.length;
}
