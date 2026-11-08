import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { addNote, formatTimecode } from '@rt-buddy/core';
import type { RootStack } from '../App';
import { caseRoot, caseSecrets, importFile, useVault } from '../state';
import { Body, Busy, Button, Field, Glyph, Notice, Screen, Title, useColors } from '../ui';

const PROMPTS = [
  { glyph: '👤', word: 'Who' },
  { glyph: '💬', word: 'What' },
  { glyph: '🕒', word: 'When' },
  { glyph: '📍', word: 'Where' },
];

export function NoteScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'Note'>) {
  const { id } = route.params;
  const vault = useVault();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [significance, setSignificance] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!text.trim()) return setError('The note is empty. Write what happened first.');
    setBusy(true);
    try {
      const item = await addNote(vault.fs, caseRoot(id), { title: title || 'Note', text, significance }, await caseSecrets(vault, id));
      navigation.replace('Item', { id, itemId: item.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const c = useColors();
  const addPrompt = (word: string) => setText((t) => `${t}${t && !t.endsWith('\n') ? '\n' : ''}${word}: `);

  return (
    <Screen footer={busy ? <Busy label="Saving and signing…" /> : <Button label="Save note" onPress={save} />}>
      <Title subtitle="Write it down soon, while you remember. The note is signed and timestamped like a photo.">Write a note</Title>
      <Field label="Title" help="For example: Phone call with landlord about the heater" value={title} onChangeText={setTitle} />
      <View style={{ gap: 6 }}>
        <Body muted small>
          Tap to add a line:
        </Body>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {PROMPTS.map((p) => (
            <Pressable
              key={p.word}
              accessibilityRole="button"
              accessibilityLabel={`Add a ${p.word} line`}
              onPress={() => addPrompt(p.word)}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 999, backgroundColor: pressed ? c.accent : c.accentSoft })}
            >
              <Glyph size={18}>{p.glyph}</Glyph>
              <Text style={{ fontSize: 16, fontWeight: '700', color: c.accent }}>{p.word}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Field label="Note" value={text} onChangeText={setText} multiline placeholder={'Who: my landlord\nWhat: said the heater would be fixed next week'} />
      <Field label="Why it matters" help="How does this help your side?" value={significance} onChangeText={setSignificance} multiline />
      {error ? <Notice tone="error">{error}</Notice> : null}
    </Screen>
  );
}

export function AudioScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'Audio'>) {
  const { id } = route.params;
  const vault = useVault();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 500);
  const startedAt = useRef<Date | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) setError('Microphone permission is needed to record audio.');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    })();
  }, []);

  const start = async () => {
    setError(null);
    await recorder.prepareToRecordAsync();
    startedAt.current = new Date();
    recorder.record();
  };

  const stop = async () => {
    setBusy('Saving recording…');
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error('The recording could not be saved.');
      const when = startedAt.current ?? new Date();
      const name = `recording-${when.toISOString().replace(/[-:]/g, '').slice(0, 15)}.m4a`;
      const item = await importFile(vault, id, { uri, name, mimeType: 'audio/mp4' }, { kind: 'audio', title: 'Audio recording', capturedAt: when });
      navigation.replace('Item', { id, itemId: item.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };

  const c = useColors();
  const recording = state.isRecording;
  return (
    <Screen>
      <Title>Record audio</Title>
      <Notice tone="warning">
        Recording people may have legal limits. In Canada you can generally record a conversation you take part in, but check official guidance or ask TRAC if unsure.
      </Notice>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {busy ? <Busy label={busy} /> : null}
      <View style={{ alignItems: 'center', gap: 16, marginVertical: 24 }}>
        <Pressable
          testID={recording ? 'button-stop-and-save' : 'button-start-recording'}
          accessibilityRole="button"
          accessibilityLabel={recording ? 'Stop and save' : 'Start recording'}
          accessibilityState={{ disabled: !recording && (!!busy || !!error) }}
          disabled={!recording && (!!busy || !!error)}
          onPress={recording ? stop : start}
          style={({ pressed }) => ({
            width: 132,
            height: 132,
            borderRadius: 66,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: recording ? c.danger : c.accent,
            borderWidth: 8,
            borderColor: recording ? c.dangerSoft : c.accentSoft,
            opacity: !recording && (busy || error) ? 0.45 : 1,
            transform: [{ scale: pressed ? 0.95 : 1 }],
          })}
        >
          {recording ? <View style={{ width: 40, height: 40, borderRadius: 6, backgroundColor: c.accentFg }} /> : <Glyph size={48}>🎙️</Glyph>}
        </Pressable>
        <Text style={{ fontSize: 17, fontWeight: '700', color: c.fg }}>{recording ? 'Stop and save' : 'Start recording'}</Text>
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 30, fontWeight: '800', fontVariant: ['tabular-nums'], color: recording ? c.danger : c.muted }}>
          {recording ? `Recording… ${formatTimecode(state.durationMillis / 1000)}` : 'Ready to record'}
        </Text>
      </View>
      <Body muted>After saving, add the times of the important moments.</Body>
    </Screen>
  );
}
