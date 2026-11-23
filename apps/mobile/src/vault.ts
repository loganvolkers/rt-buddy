import { Directory, File, Paths } from 'expo-file-system';
import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { DEFAULT_OTS_CONFIG, EncryptedFileSystem, type FileSystemPort, type HttpFetch, type OtsConfig, fromBase64, toBase64 } from '@rt-buddy/core';
import { ExpoFileSystem, readHead, readUri, sha256Uri } from './expo-fs';
import { expoAesGcm } from './native-crypto';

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

/** Plain storage that can hand a file to the share sheet. */
export interface ShareableFileSystem extends FileSystemPort {
  uri(path: string): string;
}

/**
 * Everything platform-specific the screens need, in one object so tests can
 * swap in memory storage and fake timestamp servers.
 */
export interface Vault {
  /** Encrypted storage for cases: every file is encrypted with the vault key. */
  fs: FileSystemPort;
  /** Raw key, used to seal each case's secrets. */
  key: Uint8Array;
  /** Plain scratch space for exports about to go to the share sheet. Cleared before each export. */
  exports: ShareableFileSystem;
  /** Network access for OpenTimestamps only. */
  fetch: HttpFetch;
  ots: OtsConfig;
  /** Read a file the camera or a picker handed us. */
  readExternal(uri: string): AsyncIterable<Uint8Array>;
  readExternalHead(uri: string): Promise<Uint8Array>;
  /** SHA-256 of a picked or captured file, natively if possible. Undefined means "let core hash it". */
  hashExternal?(uri: string): Promise<string>;
  /** Delete a temporary plain copy (camera or picker cache) once it is safely in the vault. */
  discardExternal(uri: string): void;
  /**
   * Delete plain copies other apps shared to RT Buddy that were never saved
   * (the app was closed first). Called at start-up when nothing is being shared.
   */
  sweepSharedCache?(): void;
}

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

export async function openVault(): Promise<Vault> {
  const key = await vaultKey();
  const inner = new ExpoFileSystem(new Directory(Paths.document, 'vault'));
  return {
    fs: new EncryptedFileSystem(inner, key, { aes: expoAesGcm }),
    key,
    exports: new ExpoFileSystem(new Directory(Paths.cache, 'exports')),
    fetch: appFetch,
    ots: DEFAULT_OTS_CONFIG,
    readExternal: readUri,
    readExternalHead: (uri) => readHead(uri),
    hashExternal: sha256Uri,
    discardExternal: (uri) => {
      try {
        const tmp = new File(uri);
        if (tmp.exists && tmp.uri.includes('/cache/')) tmp.delete();
      } catch {
        // Not ours to delete (for example a document provider URI).
      }
    },
    sweepSharedCache: () => {
      try {
        // expo-sharing keeps shared files in <cacheDir>/expo-sharing.
        const dir = new Directory(Paths.cache, 'expo-sharing');
        if (dir.exists) dir.delete();
      } catch {
        // Nothing to sweep, or in use: expo-sharing also deletes them after 24 hours.
      }
    },
  };
}

export const CASES_DIR = '/cases';
