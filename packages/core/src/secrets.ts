import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { bytesToUtf8, fromBase64, randomBytes, toBase64, utf8ToBytes } from './bytes';

export const SEALED_FORMAT = 'rt-buddy/sealed';

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

/** About a second on a laptop. Phones use a random key from the OS keystore instead, so they skip this. */
export const DEFAULT_SCRYPT: ScryptParams = { N: 2 ** 17, r: 8, p: 1 };

export interface SealedEnvelope {
  format: typeof SEALED_FORMAT;
  version: 1;
  cipher: 'xchacha20poly1305';
  kdf: { name: 'scrypt'; salt: string } & ScryptParams | { name: 'raw-key' };
  nonce: string;
  ciphertext: string;
}

export class WrongKeyError extends Error {
  constructor() {
    super('Could not decrypt: wrong passphrase or key, or the file was changed.');
    this.name = 'WrongKeyError';
  }
}

export async function deriveKey(passphrase: string, salt: Uint8Array, params: ScryptParams = DEFAULT_SCRYPT): Promise<Uint8Array> {
  return scryptAsync(utf8ToBytes(passphrase.normalize('NFKC')), salt, { ...params, dkLen: 32 });
}

function seal(plaintext: Uint8Array, key: Uint8Array, kdf: SealedEnvelope['kdf']): SealedEnvelope {
  const nonce = randomBytes(24);
  const aad = utf8ToBytes(`${SEALED_FORMAT}/1`);
  const ct = xchacha20poly1305(key, nonce, aad).encrypt(plaintext);
  return { format: SEALED_FORMAT, version: 1, cipher: 'xchacha20poly1305', kdf, nonce: toBase64(nonce), ciphertext: toBase64(ct) };
}

function open(env: SealedEnvelope, key: Uint8Array): Uint8Array {
  if (env.format !== SEALED_FORMAT || env.version !== 1) throw new Error('Unsupported sealed file');
  try {
    return xchacha20poly1305(key, fromBase64(env.nonce), utf8ToBytes(`${SEALED_FORMAT}/1`)).decrypt(fromBase64(env.ciphertext));
  } catch {
    throw new WrongKeyError();
  }
}

export function sealJsonWithKey(value: unknown, key: Uint8Array): SealedEnvelope {
  if (key.length !== 32) throw new Error('Key must be 32 bytes');
  return seal(utf8ToBytes(JSON.stringify(value)), key, { name: 'raw-key' });
}

export function openJsonWithKey<T>(env: SealedEnvelope, key: Uint8Array): T {
  return JSON.parse(bytesToUtf8(open(env, key))) as T;
}

export async function sealJsonWithPassphrase(value: unknown, passphrase: string, params: ScryptParams = DEFAULT_SCRYPT): Promise<SealedEnvelope> {
  const salt = randomBytes(16);
  const key = await deriveKey(passphrase, salt, params);
  return seal(utf8ToBytes(JSON.stringify(value)), key, { name: 'scrypt', salt: toBase64(salt), ...params });
}

export async function openJsonWithPassphrase<T>(env: SealedEnvelope, passphrase: string): Promise<T> {
  if (env.kdf.name !== 'scrypt') throw new Error('This file is sealed with a device key, not a passphrase');
  const { N, r, p } = env.kdf;
  const key = await deriveKey(passphrase, fromBase64(env.kdf.salt), { N, r, p });
  return JSON.parse(bytesToUtf8(open(env, key))) as T;
}

/** How a case's secrets get unlocked: a passphrase (CLI) or a raw key from the OS keystore (mobile). */
export type Unlock = { passphrase: string; scrypt?: ScryptParams } | { key: Uint8Array };

export async function sealSecrets(value: unknown, unlock: Unlock): Promise<SealedEnvelope> {
  return 'key' in unlock ? sealJsonWithKey(value, unlock.key) : sealJsonWithPassphrase(value, unlock.passphrase, unlock.scrypt);
}

export async function openSecrets<T>(env: SealedEnvelope, unlock: Unlock): Promise<T> {
  return 'key' in unlock ? openJsonWithKey<T>(env, unlock.key) : openJsonWithPassphrase<T>(env, unlock.passphrase);
}
