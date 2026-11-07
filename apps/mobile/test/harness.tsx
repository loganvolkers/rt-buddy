import { createNavigationContainerRef } from '@react-navigation/native';
import { act, render } from '@testing-library/react-native';
import { AppRoot, type RootStack } from '../src/App';
import { createMemoryVault } from '../src/testing/memory-vault';
import type { Vault } from '../src/vault';

export { MemoryShareFs, TEST_CALENDARS as CALENDARS } from '../src/testing/memory-vault';

export const makeTestVault = createMemoryVault;

export const nav = createNavigationContainerRef<RootStack>();

export async function renderApp(vault: Vault) {
  return render(<AppRoot vault={vault} navigationRef={nav} />);
}

/** The native header back button is not rendered under Jest; go back the way it would. */
export async function goBack() {
  await act(async () => nav.goBack());
}
