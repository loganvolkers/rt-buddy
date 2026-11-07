import { DarkTheme, DefaultTheme, type InitialState, NavigationContainer, type NavigationContainerRefWithCurrent } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AudioScreen, NoteScreen } from './screens/Capture';
import { CaseScreen } from './screens/Case';
import { CasesScreen, NewCaseScreen } from './screens/Cases';
import { DiagnosticsScreen } from './screens/Diagnostics';
import { ExportScreen } from './screens/Export';
import { ItemScreen } from './screens/Item';
import { AboutScreen, BackupScreen, RtbDetailsScreen } from './screens/Settings';
import { VaultProvider } from './state';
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
};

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
        <NavigationContainer theme={theme} {...(navigationRef ? { ref: navigationRef } : {})} {...(initialState ? { initialState } : {})}>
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
          </Stack.Navigator>
        </NavigationContainer>
      </VaultProvider>
    </SafeAreaProvider>
  );
}
