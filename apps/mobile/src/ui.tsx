import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Animated,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import type { StampStatus } from '@rt-buddy/core';

/** Stable test id from a label, e.g. "Why it matters" -> "why-it-matters". */
export function slugId(label: string): string {
  return label
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Calm, warm palette. Every text/background pair here meets WCAG AA; the
 * Storybook axe check enforces it. "Soft" colours are tinted surfaces for
 * notices, chips and secondary buttons.
 */
export function useColors() {
  const dark = useColorScheme() === 'dark';
  return dark
    ? {
        bg: '#101413',
        card: '#1a1f1e',
        fg: '#eef2f0',
        muted: '#b3bdb9',
        line: '#2f3735',
        accent: '#6fd6c1',
        accentFg: '#00261f',
        accentSoft: '#173430',
        danger: '#ff9d92',
        dangerSoft: '#3a1c19',
        ok: '#8fe0a1',
        okSoft: '#183021',
        warn: '#ffd27a',
        warnSoft: '#36290c',
      }
    : {
        bg: '#f6f5f1',
        card: '#ffffff',
        fg: '#1a1c1e',
        muted: '#53585c',
        line: '#e1ded7',
        accent: '#0b6b5d',
        accentFg: '#ffffff',
        accentSoft: '#e2f1ed',
        danger: '#b3261e',
        dangerSoft: '#fce9e7',
        ok: '#1d6b35',
        okSoft: '#e4f3e7',
        warn: '#7a5200',
        warnSoft: '#fff1d1',
      };
}
export type Colors = ReturnType<typeof useColors>;

/** Decorative emoji: hidden from screen readers, which read the label instead. */
export function Glyph({ children, size = 22 }: { children: string; size?: number }) {
  return (
    <Text aria-hidden accessibilityElementsHidden importantForAccessibility="no" style={{ fontSize: size, lineHeight: Math.round(size * 1.3), textAlign: 'center' }}>
      {children}
    </Text>
  );
}

const nativeDriver = Platform.OS !== 'web';

/** Fades and slides its content in, so new messages are noticed. */
export function Appear({ children }: { children: ReactNode }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 220, useNativeDriver: nativeDriver }).start();
  }, [v]);
  return <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }}>{children}</Animated.View>;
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

export function Screen({ children, scroll = true, footer, edges = ['bottom', 'left', 'right'] }: { children: ReactNode; scroll?: boolean; footer?: ReactNode; edges?: Edge[] }) {
  const c = useColors();
  const keyboardHeight = useKeyboardHeight();
  const body = <View style={styles.inner}>{children}</View>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={edges}>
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
        <View style={[styles.footer, { backgroundColor: c.bg, borderTopColor: c.line, marginBottom: keyboardHeight }]}>{footer}</View>
      ) : null}
    </SafeAreaView>
  );
}

export function Title({ children, subtitle }: { children: ReactNode; subtitle?: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ marginBottom: 8 }}>
      <Text accessibilityRole="header" style={[styles.title, { color: c.fg }]}>
        {children}
      </Text>
      {subtitle ? <Text style={[styles.body, { color: c.muted }]}>{subtitle}</Text> : null}
    </View>
  );
}

export function Heading({ children, glyph }: { children: ReactNode; glyph?: string }) {
  const c = useColors();
  return (
    <View style={styles.headingRow}>
      {glyph ? <Glyph size={20}>{glyph}</Glyph> : null}
      <Text accessibilityRole="header" style={[styles.heading, { color: c.fg }]}>
        {children}
      </Text>
    </View>
  );
}

export function Body({ children, muted, small, bold }: { children: ReactNode; muted?: boolean; small?: boolean; bold?: boolean }) {
  const c = useColors();
  return <Text style={[small ? styles.small : styles.body, { color: muted ? c.muted : c.fg }, bold ? { fontWeight: '700' } : null]}>{children}</Text>;
}

type ButtonKind = 'primary' | 'secondary' | 'danger' | 'quiet';

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  hint,
  glyph,
  testID,
}: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  hint?: string;
  /** Emoji shown before the label (not on primary buttons). */
  glyph?: string;
  testID?: string;
}) {
  const c = useColors();
  const look = {
    primary: { bg: c.accent, fg: c.accentFg },
    secondary: { bg: c.accentSoft, fg: c.accent },
    danger: { bg: c.dangerSoft, fg: c.danger },
    quiet: { bg: 'transparent', fg: c.accent },
  }[kind];
  return (
    <Pressable
      testID={testID ?? `button-${slugId(label)}`}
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
        kind === 'quiet' ? styles.quietButton : null,
        { backgroundColor: look.bg, opacity: disabled ? 0.45 : pressed ? 0.85 : 1, transform: [{ scale: pressed && !disabled ? 0.98 : 1 }] },
      ]}
    >
      {glyph ? <Glyph size={20}>{glyph}</Glyph> : null}
      <Text style={[styles.buttonText, { color: look.fg }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * A big square picture button for the main capture actions. The visible word
 * is short ("Photo"); the accessible name is the full action ("Take a photo").
 */
export function ActionTile({ glyph, label, name, onPress, disabled }: { glyph: string; label: string; name: string; onPress: () => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      testID={`button-${slugId(name)}`}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: c.card, borderColor: pressed ? c.accent : c.line, opacity: disabled ? 0.45 : 1, transform: [{ scale: pressed && !disabled ? 0.96 : 1 }] },
      ]}
    >
      <View style={[styles.tileIcon, { backgroundColor: c.accentSoft }]}>
        <Glyph size={30}>{glyph}</Glyph>
      </View>
      <Text style={[styles.tileText, { color: c.fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Grid({ children }: { children: ReactNode }) {
  return <View style={styles.grid}>{children}</View>;
}

/** A tappable list row: icon, text, chevron. */
export function Row({ glyph, title, subtitle, onPress, label, external }: { glyph: string; title: string; subtitle?: string; onPress: () => void; label?: string; external?: boolean }) {
  const c = useColors();
  const name = label ?? title;
  return (
    <Pressable
      testID={`button-${slugId(name)}`}
      accessibilityRole={external ? 'link' : 'button'}
      accessibilityLabel={name}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.accentSoft : c.card, borderColor: c.line }]}
    >
      <Glyph size={22}>{glyph}</Glyph>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowTitle, { color: c.fg }]}>{title}</Text>
        {subtitle ? <Text style={[styles.small, { color: c.muted }]}>{subtitle}</Text> : null}
      </View>
      <Text aria-hidden accessibilityElementsHidden importantForAccessibility="no" style={[styles.chevron, { color: c.muted }]}>
        {external ? '↗' : '›'}
      </Text>
    </Pressable>
  );
}

export function Field({ label, help, ...input }: { label: string; help?: string } & TextInputProps) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={[styles.label, { color: c.fg }]}>{label}</Text>
      {help ? <Text style={[styles.help, { color: c.muted }]}>{help}</Text> : null}
      <TextInput
        testID={`field-${slugId(label)}`}
        accessibilityLabel={label}
        {...(help ? { accessibilityHint: help } : {})}
        placeholderTextColor={c.muted}
        {...input}
        onFocus={(e) => {
          setFocused(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          input.onBlur?.(e);
        }}
        style={[
          styles.input,
          { color: c.fg, borderColor: focused ? c.accent : c.line, borderWidth: focused ? 2 : 1, padding: focused ? 11 : 12, backgroundColor: c.card, minHeight: input.multiline ? 104 : 50 },
          Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
        ]}
      />
    </View>
  );
}

const STAMP_TEXT: Record<StampStatus, string> = {
  unstamped: 'Not timestamped yet',
  pending: 'Timestamp pending',
  confirmed: 'Timestamp confirmed',
};

function stampLook(c: Colors, status: StampStatus) {
  return status === 'confirmed' ? { fg: c.ok, bg: c.okSoft, mark: '✓' } : status === 'pending' ? { fg: c.warn, bg: c.warnSoft, mark: '⏳' } : { fg: c.muted, bg: c.line, mark: '○' };
}

/** Stamp status in words (and colour), never colour alone. */
export function StampBadge({ status }: { status: StampStatus }) {
  const c = useColors();
  const l = stampLook(c, status);
  return (
    <Text accessibilityLabel={STAMP_TEXT[status]} style={[styles.badge, { color: status === 'unstamped' ? c.fg : l.fg, backgroundColor: l.bg }]}>
      {l.mark} {STAMP_TEXT[status]}
    </Text>
  );
}

/** A small rounded label, e.g. "Add: why it matters". */
export function Chip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'warning' | 'ok' }) {
  const c = useColors();
  const look = tone === 'warning' ? { fg: c.warn, bg: c.warnSoft } : tone === 'ok' ? { fg: c.ok, bg: c.okSoft } : { fg: c.fg, bg: c.accentSoft };
  return <Text style={[styles.badge, { color: look.fg, backgroundColor: look.bg }]}>{children}</Text>;
}

export function Card({
  children,
  onPress,
  label,
  tone,
  checked,
}: {
  children: ReactNode;
  onPress?: () => void;
  label?: string;
  tone?: 'accent' | 'ok';
  /** Makes a tappable card one choice in a group (a radio button), selected or not. */
  checked?: boolean;
}) {
  const c = useColors();
  const tint = tone === 'accent' ? { backgroundColor: c.accentSoft, borderColor: c.accentSoft } : tone === 'ok' ? { backgroundColor: c.okSoft, borderColor: c.okSoft } : { backgroundColor: c.card, borderColor: c.line };
  const style = [styles.card, tint];
  if (!onPress) return <View style={style}>{children}</View>;
  return (
    <Pressable
      accessibilityRole={checked === undefined ? 'button' : 'radio'}
      {...(checked === undefined ? {} : { 'aria-checked': checked })}
      {...(label ? { accessibilityLabel: label } : {})}
      onPress={onPress}
      style={({ pressed }) => [...style, pressed ? { borderColor: c.accent, transform: [{ scale: 0.99 }] } : null]}
    >
      {children}
    </Pressable>
  );
}

const NOTICE_GLYPH = { info: 'ℹ️', success: '✅', warning: '⚠️', error: '❗' } as const;

export function Notice({
  children,
  tone = 'info',
  action,
}: {
  children: ReactNode;
  tone?: 'info' | 'success' | 'error' | 'warning';
  action?: { label: string; onPress: () => void };
}) {
  const c = useColors();
  const bg = { info: c.accentSoft, success: c.okSoft, warning: c.warnSoft, error: c.dangerSoft }[tone];
  return (
    <Appear>
      <View accessibilityRole={tone === 'error' ? 'alert' : 'text'} accessibilityLiveRegion="polite" style={[styles.notice, { backgroundColor: bg }]}>
        <Glyph size={18}>{NOTICE_GLYPH[tone]}</Glyph>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={[styles.body, { color: c.fg }]}>{children}</Text>
          {action ? (
            <Pressable
              testID={`button-${slugId(action.label)}`}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              onPress={action.onPress}
              style={({ pressed }) => [styles.noticeAction, { borderColor: c.fg, opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={[styles.small, { color: c.fg, fontWeight: '700' }]}>{action.label} ›</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Appear>
  );
}

export function Busy({ label }: { label: string }) {
  const c = useColors();
  return (
    <View accessibilityLiveRegion="polite" style={[styles.busy, { backgroundColor: c.accentSoft }]}>
      <ActivityIndicator color={c.accent} accessibilityLabel={label} />
      <Text style={[styles.body, { color: c.fg }]}>{label}</Text>
    </View>
  );
}

/** A thin bar split into coloured parts, e.g. confirmed / pending / not yet. */
export function Meter({ parts }: { parts: { value: number; color: string }[] }) {
  const c = useColors();
  const total = parts.reduce((n, p) => n + p.value, 0);
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.meter, { backgroundColor: c.line }]}>
      {total > 0 ? parts.filter((p) => p.value > 0).map((p, i) => <View key={i} style={{ flex: p.value, backgroundColor: p.color }} />) : null}
    </View>
  );
}

/** "Show technical details" — keeps hashes and ids out of the way until asked for. */
export function Disclosure({ label, children }: { label: string; children: ReactNode }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable
        testID={`button-${slugId(label)}`}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={({ pressed }) => [styles.disclosure, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Text style={[styles.body, { color: c.accent, fontWeight: '600' }]}>
          {open ? '▾' : '▸'} {label}
        </Text>
      </Pressable>
      {open ? <Appear><View style={{ gap: 6, paddingLeft: 4 }}>{children}</View></Appear> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  inner: { padding: 16, gap: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  footer: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, gap: 6 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.3 },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 18, marginBottom: 2 },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  body: { fontSize: 17, lineHeight: 24 },
  small: { fontSize: 15, lineHeight: 20 },
  label: { fontSize: 17, fontWeight: '700', marginBottom: 2 },
  help: { fontSize: 15, lineHeight: 20, marginBottom: 6 },
  input: { borderRadius: 12, fontSize: 17, textAlignVertical: 'top' },
  button: { minHeight: 52, borderRadius: 14, paddingHorizontal: 18, paddingVertical: 12, flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center' },
  quietButton: { minHeight: 44, paddingVertical: 8 },
  buttonText: { fontSize: 17, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '40%', minHeight: 112, borderRadius: 18, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12 },
  tileIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  tileText: { fontSize: 17, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10 },
  rowTitle: { fontSize: 17, fontWeight: '600' },
  chevron: { fontSize: 24, lineHeight: 26, fontWeight: '300' },
  badge: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, fontSize: 14, lineHeight: 20, fontWeight: '600', overflow: 'hidden' },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 4 },
  notice: { flexDirection: 'row', gap: 10, borderRadius: 14, padding: 12, alignItems: 'flex-start' },
  noticeAction: { alignSelf: 'flex-start', borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, minHeight: 36, justifyContent: 'center' },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, padding: 12 },
  meter: { height: 8, borderRadius: 4, overflow: 'hidden', flexDirection: 'row', marginVertical: 4 },
  disclosure: { minHeight: 44, justifyContent: 'center' },
});

/** A rounded square picture, or an emoji on a tinted tile when there is none. */
export function Thumb({ uri, glyph, size = 56 }: { uri: string | null; glyph: string; size?: number }) {
  const c = useColors();
  const frame = { width: size, height: size, borderRadius: size / 4, overflow: 'hidden' as const, backgroundColor: c.accentSoft, alignItems: 'center' as const, justifyContent: 'center' as const };
  return (
    <View style={frame} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {uri ? <Appear><Image source={{ uri }} style={{ width: size, height: size }} resizeMode="cover" /></Appear> : <Glyph size={Math.round(size / 2)}>{glyph}</Glyph>}
    </View>
  );
}

/**
 * A photo on the item screen. Shows the small preview at once, the full photo
 * when it has loaded, and opens full screen when tapped.
 */
export function PhotoPreview({ uri, label }: { uri: string; label: string }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const img = (mode: 'cover' | 'contain') => (
    <Image
      source={{ uri }}
      style={{ width: '100%', height: '100%' }}
      resizeMode={mode}
      // Android: decode at view size, so a 12 MP photo does not fill memory.
      resizeMethod="resize"
    />
  );
  return (
    <>
      <Pressable
        testID="button-view-photo"
        accessibilityRole="button"
        accessibilityLabel={`${label}. View full screen`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({ width: '100%', aspectRatio: 4 / 3, borderRadius: 18, overflow: 'hidden', backgroundColor: c.line, transform: [{ scale: pressed ? 0.99 : 1 }] })}
      >
        {img('cover')}
        <View style={{ position: 'absolute', right: 10, bottom: 10, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
          <Text style={{ color: '#fff', fontSize: 15, fontWeight: '700' }}>⤢ View</Text>
        </View>
      </Pressable>
      <Modal visible={open} animationType="fade" onRequestClose={() => setOpen(false)} statusBarTranslucent>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          {img('contain')}
          <Pressable
            testID="button-close-photo"
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={() => setOpen(false)}
            style={({ pressed }) => ({ position: 'absolute', top: 48, right: 16, minHeight: 48, paddingHorizontal: 18, borderRadius: 999, justifyContent: 'center', backgroundColor: pressed ? '#444' : 'rgba(40,40,40,0.85)' })}
          >
            <Text style={{ color: '#fff', fontSize: 17, fontWeight: '700' }}>✕ Close</Text>
          </Pressable>
        </View>
      </Modal>
    </>
  );
}

/**
 * Pick one of a few options: large rounded chips that read as radio buttons.
 * Test ids are `button-<label>` so the emulator flows can tap them.
 */
export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string; glyph?: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const c = useColors();
  return (
    <View style={{ marginBottom: 16, gap: 6 }}>
      <Text style={[styles.label, { color: c.fg }]}>{label}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              testID={`button-${slugId(o.label)}`}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              aria-checked={on}
              onPress={() => {
                Keyboard.dismiss();
                onChange(o.value);
              }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                minHeight: 44,
                paddingHorizontal: 14,
                borderRadius: 999,
                borderWidth: 2,
                borderColor: on ? c.accent : c.line,
                backgroundColor: on ? c.accentSoft : c.card,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              {o.glyph ? <Glyph size={18}>{o.glyph}</Glyph> : null}
              <Text style={{ fontSize: 16, fontWeight: on ? '800' : '600', color: on ? c.accent : c.fg }}>
                {on ? '✓ ' : ''}
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Text the person may want to read closely or copy, such as a letter preview. */
export function Preview({ children, label }: { children: string; label: string }) {
  const c = useColors();
  return (
    <View accessible accessibilityLabel={`${label}: ${children}`} style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
      <Text selectable style={{ fontSize: 15, lineHeight: 22, color: c.fg }}>
        {children}
      </Text>
    </View>
  );
}
