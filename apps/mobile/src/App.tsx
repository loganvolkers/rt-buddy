import { DarkTheme, DefaultTheme, type InitialState, NavigationContainer, type NavigationContainerRefWithCurrent, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AudioScreen, NoteScreen } from './screens/Capture';
import { CaseScreen } from './screens/Case';
import { CasesScreen, NewCaseScreen } from './screens/Cases';
import { DiagnosticsScreen } from './screens/Diagnostics';
import { ExportScreen } from './screens/Export';
import { ItemScreen } from './screens/Item';
import { ComposeScreen, LogCallScreen, LogMessageScreen, NewIssueScreen, TenancyScreen } from './screens/Landlord';
import { ShareIntoScreen } from './screens/ShareInto';
import { AboutScreen, BackupScreen, RtbDetailsScreen } from './screens/Settings';
import { useShareInbox } from './share-inbox';
import { VaultProvider, useVault } from './state';
import type { Vault } from './vault';
import { Busy, Screen, useColors } from './ui';

export type RootStack = {
  Cases: undefined;
  NewCase: undefined;
  Case: { id: string };
  Item: { id: string; itemId: string };
  Note: { id: string };
  Audio: { id: string };
  Export: { id: string };
  RtbDetails: { id: string };
  Backup: { id?: string };
  About: undefined;
  Diagnostics: undefined;
  NewIssue: undefined;
  Tenancy: { id: string };
  Compose: { id: string; templateId?: string };
  LogMessage: { id: string };
  LogCall: { id: string; emergency?: boolean };
  ShareInto: undefined;
};

/** When another app shares something to RT Buddy, open the screen that files it into a case. */
function ShareListener({ navigation, ready }: { navigation: NavigationContainerRefWithCurrent<RootStack>; ready: boolean }) {
  // Each share produces a new payload list (the same length or not), so react to the list itself.
  const { sharedPayloads } = useShareInbox();
  const vault = useVault();
  const swept = useRef(false);
  useEffect(() => {
    // At start-up with nothing being shared, any shared files left in the cache were never saved.
    if (swept.current) return;
    swept.current = true;
    if (sharedPayloads.length === 0) vault.sweepSharedCache?.();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ready || sharedPayloads.length === 0) return;
    if (navigation.getCurrentRoute()?.name !== 'ShareInto') navigation.navigate('ShareInto');
  }, [ready, sharedPayloads, navigation]);
  return null;
}

const Stack = createNativeStackNavigator<RootStack>();

export default function App() {
  return <AppRoot />;
}

/** `vault` and `navigationRef` are only passed by tests; the app opens the real vault. */
export function AppRoot({
  vault,
  navigationRef,
  initialState,
}: {
  vault?: Vault;
  navigationRef?: NavigationContainerRefWithCurrent<RootStack>;
  initialState?: InitialState;
}) {
  const dark = useColorScheme() === 'dark';
  const c = useColors();
  const base = dark ? DarkTheme : DefaultTheme;
  const theme = { ...base, colors: { ...base.colors, primary: c.accent, background: c.bg, card: c.bg, text: c.fg, border: c.line } };
  // Every screen shows its own large title, so the header only carries the
  // back arrow. Titles are still set for screen readers and back labels.
  const plain = { headerTitle: () => null, headerShadowVisible: false } as const;
  const ownRef = useMemo(() => createNavigationContainerRef<RootStack>(), []);
  const ref = navigationRef ?? ownRef;
  const [ready, setReady] = useState(false);
  return (
    <SafeAreaProvider>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <VaultProvider
        {...(vault ? { vault } : {})}
        fallback={
          <Screen>
            <Busy label="Opening your vault…" />
          </Screen>
        }
      >
        <NavigationContainer theme={theme} ref={ref} onReady={() => setReady(true)} {...(initialState ? { initialState } : {})}>
          <ShareListener navigation={ref} ready={ready} />
          <Stack.Navigator screenOptions={{ ...plain, headerTintColor: c.fg }}>
            <Stack.Screen name="Cases" component={CasesScreen} options={{ title: 'RT Buddy', headerShown: false }} />
            <Stack.Screen name="NewCase" component={NewCaseScreen} options={{ title: 'New case' }} />
            <Stack.Screen name="Case" component={CaseScreen} options={{ title: 'Case' }} />
            <Stack.Screen name="Item" component={ItemScreen} options={{ title: 'Evidence item' }} />
            <Stack.Screen name="Note" component={NoteScreen} options={{ title: 'Write a note' }} />
            <Stack.Screen name="Audio" component={AudioScreen} options={{ title: 'Record audio' }} />
            <Stack.Screen name="Export" component={ExportScreen} options={{ title: 'Evidence package' }} />
            <Stack.Screen name="RtbDetails" component={RtbDetailsScreen} options={{ title: 'RTB details' }} />
            <Stack.Screen name="Backup" component={BackupScreen} options={{ title: 'Back up or restore' }} />
            <Stack.Screen name="About" component={AboutScreen} options={{ title: 'Privacy and help' }} />
            <Stack.Screen name="Diagnostics" component={DiagnosticsScreen} options={{ title: 'Diagnostics' }} />
            <Stack.Screen name="NewIssue" component={NewIssueScreen} options={{ title: "Something's wrong" }} />
            <Stack.Screen name="Tenancy" component={TenancyScreen} options={{ title: 'Your tenancy' }} />
            <Stack.Screen name="Compose" component={ComposeScreen} options={{ title: 'Write to your landlord' }} />
            <Stack.Screen name="LogMessage" component={LogMessageScreen} options={{ title: 'Log a message' }} />
            <Stack.Screen name="LogCall" component={LogCallScreen} options={{ title: 'Log a phone call' }} />
            <Stack.Screen name="ShareInto" component={ShareIntoScreen} options={{ title: 'Add to RT Buddy' }} />
          </Stack.Navigator>
        </NavigationContainer>
      </VaultProvider>
    </SafeAreaProvider>
  );
}
