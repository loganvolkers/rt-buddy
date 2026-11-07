import { Directory, Paths } from 'expo-file-system';
import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { EncryptedFileSystem, fromBase64, toBase64, type HttpFetch } from '@rt-buddy/core';
import { ExpoFileSystem } from './expo-fs';

const KEY_NAME = 'rtb.vault.key.v1';

/**
 * The vault key lives in the Android Keystore (through expo-secure-store),
 * never in the app's files. If the app's data is cleared, the key and the
 * vault go together, so back up cases (Backup screen) to keep them.
 */
async function vaultKey(): Promise<Uint8Array> {
  const existing = await SecureStore.getItemAsync(KEY_NAME, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  if (existing) return fromBase64(existing);
  const key = getRandomBytes(32);
  await SecureStore.setItemAsync(KEY_NAME, toBase64(key), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  return key;
}

export interface Vault {
  /** Encrypted storage for cases: every file is encrypted with the vault key. */
  fs: EncryptedFileSystem;
  /** Raw key, used to seal each case's secrets. */
  key: Uint8Array;
  /** Plain scratch space for exports that are about to go to the share sheet. Cleared before each export. */
  exports: ExpoFileSystem;
}

export async function openVault(): Promise<Vault> {
  const key = await vaultKey();
  const inner = new ExpoFileSystem(new Directory(Paths.document, 'vault'));
  return {
    fs: new EncryptedFileSystem(inner, key),
    key,
    exports: new ExpoFileSystem(new Directory(Paths.cache, 'exports')),
  };
}

export const CASES_DIR = '/cases';

/** OpenTimestamps calendar calls go through the platform fetch. Only hashes are sent. */
export const appFetch: HttpFetch = async (url, init) => {
  const res = await fetch(url, {
    method: init.method,
    headers: init.headers,
    ...(init.body ? { body: init.body as unknown as BodyInit } : {}),
    ...(init.signal ? { signal: init.signal } : {}),
  });
  return { status: res.status, arrayBuffer: () => res.arrayBuffer() };
};
