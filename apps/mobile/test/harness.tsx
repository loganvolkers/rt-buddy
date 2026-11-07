import { createNavigationContainerRef } from '@react-navigation/native';
import { act, render } from '@testing-library/react-native';
import {
  DEFAULT_OTS_CONFIG,
  EncryptedFileSystem,
  FakeCalendarNetwork,
  MemoryFileSystem,
} from '@rt-buddy/core';
import { AppRoot, type RootStack } from '../src/App';
import type { ShareableFileSystem, Vault } from '../src/vault';

export class MemoryShareFs extends MemoryFileSystem implements ShareableFileSystem {
  uri(path: string) {
    return `memory://${path}`;
  }
}

export const CALENDARS = ['https://cal-a.test', 'https://cal-b.test'];

/** A vault on memory storage, with fake timestamp servers and "external" files the pickers can return. */
export function makeTestVault() {
  const key = new Uint8Array(32).map((_, i) => i + 1);
  const disk = new MemoryFileSystem();
  const external = new MemoryFileSystem();
  const net = new FakeCalendarNetwork(CALENDARS);
  const discarded: string[] = [];
  const vault: Vault = {
    fs: new EncryptedFileSystem(disk, key),
    key,
    exports: new MemoryShareFs(),
    fetch: net.fetch,
    ots: { ...DEFAULT_OTS_CONFIG, calendars: CALENDARS, upgradeWhitelist: CALENDARS },
    readExternal: (uri) => external.readStream(uri.replace('file://', '')),
    readExternalHead: async (uri) => (await external.readFile(uri.replace('file://', ''))).subarray(0, 256 * 1024),
    discardExternal: (uri) => discarded.push(uri),
  };
  return { vault, disk, external, net, discarded };
}

export const nav = createNavigationContainerRef<RootStack>();

export async function renderApp(vault: Vault) {
  return render(<AppRoot vault={vault} navigationRef={nav} />);
}

/** The native header back button is not rendered under Jest; go back the way it would. */
export async function goBack() {
  await act(async () => nav.goBack());
}
