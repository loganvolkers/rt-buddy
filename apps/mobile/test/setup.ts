import { webcrypto } from 'node:crypto';

// Core needs crypto.getRandomValues; the app gets it from expo-crypto.
if (!(globalThis as { crypto?: Crypto }).crypto?.getRandomValues) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

// Incoming shares: tests put payloads in `__incoming` before rendering the app.
jest.mock('expo-sharing', () => {
  const incoming = { payloads: [] as unknown[], resolved: [] as unknown[] };
  const clearSharedPayloads = jest.fn(() => {
    incoming.payloads = [];
    incoming.resolved = [];
  });
  return {
    shareAsync: jest.fn(async () => {}),
    isAvailableAsync: jest.fn(async () => true),
    clearSharedPayloads,
    __incoming: incoming,
    useIncomingShare: () => ({
      sharedPayloads: incoming.payloads,
      resolvedSharedPayloads: incoming.resolved,
      isResolving: false,
      error: null,
      clearSharedPayloads,
      refreshSharePayloads: () => {},
    }),
  };
});
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: {} },
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
  setAudioModeAsync: jest.fn(async () => {}),
  useAudioRecorder: jest.fn(() => ({ prepareToRecordAsync: jest.fn(), record: jest.fn(), stop: jest.fn(), uri: null })),
  useAudioRecorderState: jest.fn(() => ({ isRecording: false, durationMillis: 0 })),
}));
