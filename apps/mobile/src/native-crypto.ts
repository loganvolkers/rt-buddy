import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import type { AesGcmProvider } from '@rt-buddy/core';

/**
 * AES-256-GCM from the platform (Android's crypto provider via expo-crypto).
 * JavaScript AES under Hermes managed about 1 MB/s on the CI emulator; this
 * keeps large videos practical. The Diagnostics self-test checks its output
 * against core's built-in implementation on every CI run.
 */
export const expoAesGcm: AesGcmProvider = {
  importKey: (raw) => AESEncryptionKey.import(raw),
  seal: async (key, nonce, aad, plaintext) => {
    const sealed = await aesEncryptAsync(plaintext, key as AESEncryptionKey, { nonce: { bytes: nonce }, additionalData: aad, tagLength: 16 });
    return sealed.ciphertext({ includeTag: true });
  },
  open: async (key, nonce, aad, sealed) => {
    const data = AESSealedData.fromParts(nonce, sealed, 16);
    return aesDecryptAsync(data, key as AESEncryptionKey, { additionalData: aad, output: 'bytes' });
  },
};
