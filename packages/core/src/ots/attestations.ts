import { bytesToHex, bytesToUtf8, equalBytes, hexToBytes, utf8ToBytes } from '../bytes';
import { OtsFormatError, Reader, Writer, compareBytes } from './codec';

export const MAX_PAYLOAD_LENGTH = 8192;
export const MAX_URI_LENGTH = 1000;

const TAG = {
  pending: hexToBytes('83dfe30d2ef90c8e'),
  bitcoin: hexToBytes('0588960d73d71901'),
  litecoin: hexToBytes('06869a0d73d71b45'),
  ethereum: hexToBytes('30fe8087b5c7ead7'),
};

export type Attestation =
  | { type: 'pending'; uri: string }
  | { type: 'bitcoin'; height: number }
  | { type: 'litecoin'; height: number }
  | { type: 'ethereum'; height: number }
  | { type: 'unknown'; tag: Uint8Array; payload: Uint8Array };

const URI_CHARS = /^[A-Za-z0-9._/:-]+$/;

export function tagOf(a: Attestation): Uint8Array {
  return a.type === 'unknown' ? a.tag : TAG[a.type];
}

function payloadOf(a: Attestation): Uint8Array {
  const w = new Writer();
  switch (a.type) {
    case 'pending':
      w.varbytes(utf8ToBytes(a.uri));
      break;
    case 'bitcoin':
    case 'litecoin':
    case 'ethereum':
      w.varuint(a.height);
      break;
    case 'unknown':
      return a.payload;
  }
  return w.finish();
}

export function writeAttestation(w: Writer, a: Attestation): void {
  w.bytes(tagOf(a)).varbytes(payloadOf(a));
}

export function readAttestation(r: Reader): Attestation {
  const tag = r.bytes(8);
  const payload = r.varbytes(MAX_PAYLOAD_LENGTH);
  const pr = new Reader(payload);
  if (equalBytes(tag, TAG.pending)) {
    const uriBytes = pr.varbytes(MAX_URI_LENGTH);
    const uri = bytesToUtf8(uriBytes);
    if (!URI_CHARS.test(uri)) throw new OtsFormatError('Invalid characters in calendar URI');
    return { type: 'pending', uri };
  }
  for (const type of ['bitcoin', 'litecoin', 'ethereum'] as const) {
    if (equalBytes(tag, TAG[type])) return { type, height: pr.varuint() };
  }
  return { type: 'unknown', tag: Uint8Array.from(tag), payload: Uint8Array.from(payload) };
}

/** Reference sort order: by tag; within a type, by URI or height; unknown by payload. */
export function compareAttestations(a: Attestation, b: Attestation): number {
  const t = compareBytes(tagOf(a), tagOf(b));
  if (t !== 0) return t;
  if (a.type === 'pending' && b.type === 'pending') return compareBytes(utf8ToBytes(a.uri), utf8ToBytes(b.uri));
  if ('height' in a && 'height' in b) return a.height - b.height;
  return compareBytes(payloadOf(a), payloadOf(b));
}

export function attestationKey(a: Attestation): string {
  return `${bytesToHex(tagOf(a))}:${bytesToHex(payloadOf(a))}`;
}

export function attestationToString(a: Attestation): string {
  switch (a.type) {
    case 'pending':
      return `PendingAttestation('${a.uri}')`;
    case 'unknown':
      return `UnknownAttestation(${bytesToHex(a.tag)})`;
    default:
      return `${a.type[0]!.toUpperCase()}${a.type.slice(1)}BlockHeaderAttestation(${a.height})`;
  }
}
