import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, equalBytes, randomBytes } from '../bytes';
import { DetachedTimestampFile, Timestamp } from './timestamp';

/**
 * The only network access OpenTimestamps needs. Shaped like fetch() so the
 * global fetch works in Node and React Native, and tests can pass a fake.
 */
export type HttpFetch = (
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: Uint8Array; signal?: AbortSignal },
) => Promise<{ status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

export interface OtsConfig {
  /** Calendars to submit new digests to. */
  calendars: string[];
  /**
   * Calendars we are willing to contact when upgrading. Pending attestations
   * name their calendar, so a crafted .ots file could otherwise make us call
   * any server. Anything not listed here is skipped.
   */
  upgradeWhitelist: string[];
  /** Minimum calendars that must answer before a stamp counts as submitted. */
  minCalendars: number;
  timeoutMs: number;
  /** Largest response we accept from a calendar, in bytes. */
  maxResponseBytes: number;
}

/** Public calendars used by the reference `ots` client. Only SHA-256 digests are ever sent to them. */
export const DEFAULT_OTS_CONFIG: OtsConfig = {
  calendars: [
    'https://a.pool.opentimestamps.org',
    'https://b.pool.opentimestamps.org',
    'https://a.pool.eternitywall.com',
    'https://ots.btc.catallaxy.com',
  ],
  upgradeWhitelist: [
    'https://alice.btc.calendar.opentimestamps.org',
    'https://bob.btc.calendar.opentimestamps.org',
    'https://finney.calendar.eternitywall.com',
    'https://btc.calendar.catallaxy.com',
    'https://a.pool.opentimestamps.org',
    'https://b.pool.opentimestamps.org',
    'https://a.pool.eternitywall.com',
    'https://ots.btc.catallaxy.com',
  ],
  minCalendars: 2,
  timeoutMs: 15_000,
  maxResponseBytes: 10_000,
};

const HEADERS = { Accept: 'application/vnd.opentimestamps.v1', 'User-Agent': 'rt-buddy' };

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

async function request(fetchFn: HttpFetch, url: string, method: 'GET' | 'POST', cfg: OtsConfig, body?: Uint8Array) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), cfg.timeoutMs) : undefined;
  try {
    const res = await fetchFn(url, {
      method,
      headers: method === 'POST' ? { ...HEADERS, 'Content-Type': 'application/x-www-form-urlencoded' } : HEADERS,
      ...(body ? { body } : {}),
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > cfg.maxResponseBytes) throw new Error(`Response from ${url} is too large`);
    return { status: res.status, body: buf };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface StampResult {
  proof: DetachedTimestampFile;
  calendars: string[];
  errors: { calendar: string; error: string }[];
}

/**
 * Submit a digest to the calendars. Adds a random nonce first (as `ots stamp`
 * does) so the calendar never sees the raw file hash. Throws if fewer than
 * minCalendars answer; callers keep the item as "unstamped" and retry later.
 */
export async function otsStamp(digest: Uint8Array, fetchFn: HttpFetch, cfg: OtsConfig = DEFAULT_OTS_CONFIG): Promise<StampResult> {
  const proof = DetachedTimestampFile.fromDigest(digest);
  const tip = proof.timestamp.add({ name: 'append', arg: randomBytes(16) }).add({ name: 'sha256' });
  const calendars: string[] = [];
  const errors: { calendar: string; error: string }[] = [];
  await Promise.all(
    cfg.calendars.map(async (cal) => {
      try {
        const res = await request(fetchFn, `${trimSlash(cal)}/digest`, 'POST', cfg, tip.msg);
        if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
        tip.merge(Timestamp.fromBytes(res.body, tip.msg));
        calendars.push(cal);
      } catch (e) {
        errors.push({ calendar: cal, error: e instanceof Error ? e.message : String(e) });
      }
    }),
  );
  calendars.sort();
  if (calendars.length < Math.min(cfg.minCalendars, cfg.calendars.length)) {
    const detail = errors.map((e) => `${e.calendar}: ${e.error}`).join('; ');
    throw new OtsSubmitError(`Only ${calendars.length} of ${cfg.calendars.length} calendars answered. ${detail}`, errors);
  }
  return { proof, calendars, errors };
}

export class OtsSubmitError extends Error {
  constructor(
    message: string,
    readonly errors: { calendar: string; error: string }[],
  ) {
    super(message);
    this.name = 'OtsSubmitError';
  }
}

export interface UpgradeResult {
  /** True if the proof changed and should be saved. */
  changed: boolean;
  /** True if the proof now has at least one Bitcoin attestation. */
  complete: boolean;
  skipped: string[];
  errors: { calendar: string; error: string }[];
}

/**
 * Ask each calendar named in a pending attestation whether its commitment is
 * now in a Bitcoin block, and merge any answer into the proof (in place).
 */
export async function otsUpgrade(proof: DetachedTimestampFile, fetchFn: HttpFetch, cfg: OtsConfig = DEFAULT_OTS_CONFIG): Promise<UpgradeResult> {
  const allowed = new Set(cfg.upgradeWhitelist.map(trimSlash));
  const result: UpgradeResult = { changed: false, complete: false, skipped: [], errors: [] };
  const pending = proof.timestamp.allAttestations().filter((x) => x.attestation.type === 'pending');
  for (const { node, attestation, msg } of pending) {
    if (attestation.type !== 'pending') continue;
    const cal = trimSlash(attestation.uri);
    if (!allowed.has(cal)) {
      result.skipped.push(cal);
      continue;
    }
    try {
      const res = await request(fetchFn, `${cal}/timestamp/${bytesToHex(msg)}`, 'GET', cfg);
      if (res.status === 404) continue; // not in a block yet
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      const upgraded = Timestamp.fromBytes(res.body, msg);
      const hasBlock = upgraded.allAttestations().some((x) => x.attestation.type === 'bitcoin');
      node.merge(upgraded);
      if (hasBlock) node.removeAttestation(attestation);
      result.changed = true;
    } catch (e) {
      result.errors.push({ calendar: cal, error: e instanceof Error ? e.message : String(e) });
    }
  }
  result.complete = proof.timestamp.allAttestations().some((x) => x.attestation.type === 'bitcoin');
  return result;
}

export interface BitcoinClaim {
  height: number;
  /** Merkle root the block must have, in the byte order block explorers display. */
  merkleRoot: string;
}

export interface OtsLocalVerification {
  digestMatches: boolean;
  pendingCalendars: string[];
  bitcoin: BitcoinClaim[];
  /** Attestations for chains we do not check (Litecoin, Ethereum, unknown). */
  other: string[];
}

/**
 * Check a proof without any network access: that it is for the expected
 * digest, and which Bitcoin blocks it claims. Confirming those blocks have the
 * claimed merkle root needs a Bitcoin node or block explorer (see
 * verifyBitcoinClaims), or `ots verify`.
 */
export function otsVerifyLocal(proof: DetachedTimestampFile, expectedDigest: Uint8Array): OtsLocalVerification {
  const out: OtsLocalVerification = {
    digestMatches: proof.hashOp === 'sha256' && equalBytes(proof.fileDigest, expectedDigest),
    pendingCalendars: [],
    bitcoin: [],
    other: [],
  };
  for (const { attestation, msg } of proof.timestamp.allAttestations()) {
    if (attestation.type === 'pending') out.pendingCalendars.push(attestation.uri);
    else if (attestation.type === 'bitcoin') {
      if (msg.length !== 32) continue;
      out.bitcoin.push({ height: attestation.height, merkleRoot: bytesToHex(Uint8Array.from(msg).reverse()) });
    } else out.other.push(attestation.type);
  }
  out.pendingCalendars.sort();
  out.bitcoin.sort((a, b) => a.height - b.height);
  return out;
}

/** Looks up a block's merkle root (explorer byte order) and time. Not used by default: it would be an extra network call. */
export type BlockHeaderSource = (height: number) => Promise<{ merkleRoot: string; time: number }>;

export async function verifyBitcoinClaims(claims: BitcoinClaim[], headers: BlockHeaderSource) {
  const results: { height: number; ok: boolean; time?: number; error?: string }[] = [];
  for (const c of claims) {
    try {
      const h = await headers(c.height);
      results.push({ height: c.height, ok: h.merkleRoot.toLowerCase() === c.merkleRoot, time: h.time });
    } catch (e) {
      results.push({ height: c.height, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return results;
}

/** Convenience: SHA-256 a byte array and stamp it. */
export async function otsStampBytes(data: Uint8Array, fetchFn: HttpFetch, cfg?: OtsConfig) {
  return otsStamp(sha256(data), fetchFn, cfg);
}
