import { type UseIncomingShareResult, useIncomingShare } from 'expo-sharing';
import { Platform } from 'react-native';

const NOTHING: UseIncomingShareResult = {
  sharedPayloads: [],
  resolvedSharedPayloads: [],
  clearSharedPayloads: () => {},
  isResolving: false,
  error: null,
  refreshSharePayloads: () => {},
};

/**
 * What other apps shared to RT Buddy (Android share sheet). expo-sharing
 * throws on web, where Storybook runs, so there it is always empty.
 *
 * Shared files arrive as unencrypted copies in the app's cache
 * (cacheDir/expo-sharing). Call clearSharedPayloads() as soon as they are in
 * the vault, or when the person decides not to keep them.
 */
export const useShareInbox: () => UseIncomingShareResult = Platform.OS === 'web' ? () => NOTHING : useIncomingShare;
