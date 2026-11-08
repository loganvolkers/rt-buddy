import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import {
  type KeyPoint,
  attestationIsStale,
  formatBytes,
  itemStampStatus,
  localDate,
  reattest,
  removeEvidence,
  updateEvidence,
} from '@rt-buddy/core';
import type { RootStack } from '../App';
import { caseSecrets, useCase } from '../state';
import { Body, Busy, Button, Card, Field, Heading, Notice, Screen, StampBadge, Title } from '../ui';

export function ItemScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'Item'>) {
  const { id, itemId } = route.params;
  const { manifest, reload, root, vault } = useCase(id);
  const item = manifest?.items.find((i) => i.id === itemId);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [significance, setSignificance] = useState('');
  const [points, setPoints] = useState<KeyPoint[]>([]);
  const [newAt, setNewAt] = useState('');
  const [newNote, setNewNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!item) return;
    setTitle(item.title);
    setDescription(item.description);
    setSignificance(item.significance);
    setPoints(item.keyPoints);
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!manifest) return <Screen><Busy label="Loading…" /></Screen>;
  if (!item) return <Screen><Notice tone="error">This item was not found.</Notice></Screen>;

  const av = item.kind === 'video' || item.kind === 'audio';
  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label);
    setMessage(null);
    try {
      const t = await fn();
      if (t) setMessage({ tone: 'info', text: t });
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
      await reload();
    }
  };

  const save = () =>
    run('Saving…', async () => {
      await updateEvidence(vault.fs, root, item.id, { title, description, significance, keyPoints: points });
      return 'Saved.';
    });

  const addPoint = () => {
    if (!/^(\d{1,2}:)?\d{1,2}:\d{2}$/.test(newAt.trim())) {
      setMessage({ tone: 'error', text: 'Write the time like 01:23 (minutes:seconds) or 1:02:03.' });
      return;
    }
    setPoints([...points, { at: newAt.trim(), note: newNote.trim() }]);
    setNewAt('');
    setNewNote('');
    setMessage(null);
  };

  const confirmRemove = () =>
    Alert.alert('Remove from case?', 'The item leaves the evidence list and the rest are renumbered. Its files are kept inside the case.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          void run('Removing…', async () => {
            await removeEvidence(vault.fs, root, item.id);
            navigation.goBack();
          }),
      },
    ]);

  const last = item.attestations[item.attestations.length - 1];
  const blocks = last?.ots.bitcoin?.map((b) => b.height).join(', ');

  return (
    <Screen footer={<Button label="Save" onPress={save} disabled={!!busy} />}>
      <Title>
        Evidence #{item.seq}
      </Title>
      {busy ? <Busy label={busy} /> : null}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      <Field label="Title" help="Becomes part of the file name, e.g. Living room carpet stain." value={title} onChangeText={setTitle} />
      <Field label="What it shows" help="Describe what someone will see or hear." value={description} onChangeText={setDescription} multiline />
      <Field label="Why it matters" help="How this supports your side of the dispute." value={significance} onChangeText={setSignificance} multiline />

      {av ? (
        <>
          <Heading>Key moments</Heading>
          <Body muted>The RTB asks for time codes of the important parts of recordings.</Body>
          {points.map((p, i) => (
            <Card key={`${p.at}-${i}`}>
              <Body>
                {p.at} — {p.note || '(no note)'}
              </Body>
              <Button kind="danger" label={`Remove time code ${p.at}`} onPress={() => setPoints(points.filter((_, j) => j !== i))} />
            </Card>
          ))}
          <View>
            <Field label="Time (mm:ss)" value={newAt} onChangeText={setNewAt} keyboardType="numbers-and-punctuation" placeholder="01:23" />
            <Field label="What happens at that time" value={newNote} onChangeText={setNewNote} />
            <Button kind="secondary" label="Add time code" onPress={addPoint} />
          </View>
        </>
      ) : null}

      <Heading>Proof</Heading>
      <StampBadge status={itemStampStatus(item)} />
      <Body muted>
        File: {item.original.originalName} · {formatBytes(item.original.size)} · captured {localDate(item.capturedAt, manifest.timeZone)}
      </Body>
      <Body muted>SHA-256: {item.original.sha256}</Body>
      <Body muted>
        Signed {item.attestations.length} time{item.attestations.length === 1 ? '' : 's'}
        {last ? ` · latest record ${last.uid.slice(0, 18)}…` : ''}
        {blocks ? ` · in Bitcoin block ${blocks}` : ''}
      </Body>
      {attestationIsStale(item) ? (
        <>
          <Notice tone="warning">The signed record has the earlier title or description. That is fine; sign again only if you want the record to match.</Notice>
          <Button
            kind="secondary"
            label="Sign again with current text"
            onPress={() =>
              run('Signing…', async () => {
                await updateEvidence(vault.fs, root, item.id, { title, description, significance, keyPoints: points });
                await reattest(vault.fs, root, item.id, await caseSecrets(vault, id));
                return 'Signed. Timestamp it from the case screen.';
              })
            }
          />
        </>
      ) : null}

      <Heading>Remove</Heading>
      <Button kind="danger" label="Remove from case" onPress={confirmRemove} />
    </Screen>
  );
}
