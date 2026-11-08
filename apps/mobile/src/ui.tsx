import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useColorScheme, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { StampStatus } from '@rt-buddy/core';

/** Stable test id from a label, e.g. "Why it matters" -> "why-it-matters". */
export function slugId(label: string): string {
  return label
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function useColors() {
  const dark = useColorScheme() === 'dark';
  return dark
    ? { bg: '#121212', card: '#1e1e1e', fg: '#f2f2f2', muted: '#b8b8b8', line: '#3a3a3a', accent: '#8ab4ff', accentFg: '#0b1b3a', danger: '#ff8a80', ok: '#7fd88a', warn: '#ffd166' }
    : { bg: '#ffffff', card: '#f4f5f7', fg: '#111111', muted: '#4a4a4a', line: '#d0d0d0', accent: '#0b57d0', accentFg: '#ffffff', danger: '#b3261e', ok: '#146c2e', warn: '#7a5900' };
}

/** Edge-to-edge Android ignores adjustResize; lift sticky footers above the soft keyboard. */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

export function Screen({ children, scroll = true, footer }: { children: ReactNode; scroll?: boolean; footer?: ReactNode }) {
  const c = useColors();
  const keyboardHeight = useKeyboardHeight();
  const body = <View style={styles.inner}>{children}</View>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['bottom', 'left', 'right']}>
      {scroll ? (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: footer ? 24 : 48 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {body}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{body}</View>
      )}
      {footer ? (
        <View style={[styles.footer, { borderTopColor: c.line, backgroundColor: c.bg, marginBottom: keyboardHeight }]}>{footer}</View>
      ) : null}
    </SafeAreaView>
  );
}

export function Title({ children }: { children: ReactNode }) {
  const c = useColors();
  return (
    <Text accessibilityRole="header" style={[styles.title, { color: c.fg }]}>
      {children}
    </Text>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  const c = useColors();
  return (
    <Text accessibilityRole="header" style={[styles.heading, { color: c.fg }]}>
      {children}
    </Text>
  );
}

export function Body({ children, muted }: { children: ReactNode; muted?: boolean }) {
  const c = useColors();
  return <Text style={[styles.body, { color: muted ? c.muted : c.fg }]}>{children}</Text>;
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  hint,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  hint?: string;
}) {
  const c = useColors();
  const bg = kind === 'primary' ? c.accent : 'transparent';
  const fg = kind === 'primary' ? c.accentFg : kind === 'danger' ? c.danger : c.accent;
  return (
    <Pressable
      testID={`button-${slugId(label)}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      {...(hint ? { accessibilityHint: hint } : {})}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={() => {
        // Close the keyboard on every press. Otherwise the first Android Back only
        // closes it instead of leaving the screen, which confuses people and the
        // emulator flows alike.
        Keyboard.dismiss();
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderColor: kind === 'primary' ? bg : fg, opacity: disabled ? 0.5 : pressed ? 0.75 : 1 },
      ]}
    >
      <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, help, ...input }: { label: string; help?: string } & TextInputProps) {
  const c = useColors();
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={[styles.label, { color: c.fg }]}>{label}</Text>
      {help ? <Text style={[styles.help, { color: c.muted }]}>{help}</Text> : null}
      <TextInput
        testID={`field-${slugId(label)}`}
        accessibilityLabel={label}
        {...(help ? { accessibilityHint: help } : {})}
        placeholderTextColor={c.muted}
        style={[styles.input, { color: c.fg, borderColor: c.line, backgroundColor: c.card, minHeight: input.multiline ? 96 : 48 }]}
        {...input}
      />
    </View>
  );
}

const STAMP_TEXT: Record<StampStatus, string> = {
  unstamped: 'Not timestamped yet',
  pending: 'Timestamp pending',
  confirmed: 'Timestamp confirmed',
};

/** Stamp status in words (and colour), never colour alone. */
export function StampBadge({ status }: { status: StampStatus }) {
  const c = useColors();
  const color = status === 'confirmed' ? c.ok : status === 'pending' ? c.warn : c.muted;
  return (
    <Text accessibilityLabel={STAMP_TEXT[status]} style={[styles.badge, { color, borderColor: color }]}>
      {status === 'confirmed' ? '✓ ' : status === 'pending' ? '… ' : '○ '}
      {STAMP_TEXT[status]}
    </Text>
  );
}

export function Card({ children, onPress, label }: { children: ReactNode; onPress?: () => void; label?: string }) {
  const c = useColors();
  const style = [styles.card, { backgroundColor: c.card, borderColor: c.line }];
  if (!onPress) return <View style={style}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" {...(label ? { accessibilityLabel: label } : {})} onPress={onPress} style={({ pressed }) => [...style, { opacity: pressed ? 0.8 : 1 }]}>
      {children}
    </Pressable>
  );
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'error' | 'warning' }) {
  const c = useColors();
  const color = tone === 'error' ? c.danger : tone === 'warning' ? c.warn : c.muted;
  return (
    <View accessibilityRole={tone === 'error' ? 'alert' : 'text'} style={[styles.notice, { borderLeftColor: color }]}>
      <Text style={[styles.body, { color: c.fg }]}>{children}</Text>
    </View>
  );
}

export function Busy({ label }: { label: string }) {
  const c = useColors();
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 12 }}>
      <ActivityIndicator color={c.accent} accessibilityLabel={label} />
      <Text style={[styles.body, { color: c.fg }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  inner: { padding: 16, gap: 8 },
  footer: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, borderTopWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 26, fontWeight: '700', marginBottom: 8 },
  heading: { fontSize: 20, fontWeight: '600', marginTop: 16, marginBottom: 4 },
  body: { fontSize: 17, lineHeight: 24 },
  label: { fontSize: 17, fontWeight: '600', marginBottom: 4 },
  help: { fontSize: 15, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 17, textAlignVertical: 'top' },
  button: { minHeight: 48, borderRadius: 8, borderWidth: 2, paddingHorizontal: 16, paddingVertical: 10, justifyContent: 'center', alignItems: 'center', marginVertical: 4 },
  buttonText: { fontSize: 17, fontWeight: '600' },
  badge: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2, fontSize: 14, marginTop: 6 },
  card: { borderWidth: 1, borderRadius: 10, padding: 14, marginVertical: 6 },
  notice: { borderLeftWidth: 4, paddingLeft: 12, paddingVertical: 6, marginVertical: 8 },
});
