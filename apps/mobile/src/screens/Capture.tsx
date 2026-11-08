import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { addNote, formatTimecode } from '@rt-buddy/core';
import type { RootStack } from '../App';
import { caseRoot, caseSecrets, importFile, useVault } from '../state';
import { Body, Busy, Button, Field, Notice, Screen, Title } from '../ui';

export function NoteScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'Note'>) {
  const { id } = route.params;
  const vault = useVault();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [significance, setSignificance] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!text.trim()) return setError('Write the note first.');
    setBusy(true);
    try {
      const item = await addNote(vault.fs, caseRoot(id), { title: title || 'Note', text, significance }, await caseSecrets(vault, id));
      navigation.replace('Item', { id, itemId: item.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Screen footer={busy ? <Busy label="Saving and signing…" /> : <Button label="Save note" onPress={save} />}>
      <Title>Write a note</Title>
      <Body muted>Write down what happened as soon as you can: who, what, when and where. The note is signed and timestamped like any other evidence.</Body>
      <Field label="Title" help="For example: Phone call with landlord about the heater" value={title} onChangeText={setTitle} />
      <Field label="Note" value={text} onChangeText={setText} multiline />
      <Field label="Why it matters" value={significance} onChangeText={setSignificance} multiline />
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

  return (
    <Screen>
      <Title>Record audio</Title>
      <Notice tone="warning">
        Recording people may have legal limits. In Canada you can generally record a conversation you take part in, but check official guidance or ask TRAC if unsure.
      </Notice>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {busy ? <Busy label={busy} /> : null}
      <Body>{state.isRecording ? `Recording… ${formatTimecode(state.durationMillis / 1000)}` : 'Ready to record.'}</Body>
      {state.isRecording ? <Button kind="danger" label="Stop and save" onPress={stop} /> : <Button label="Start recording" onPress={start} disabled={!!busy || !!error} />}
      <Body muted>After saving, note the time codes of the important moments.</Body>
    </Screen>
  );
}
