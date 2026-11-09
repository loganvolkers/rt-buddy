import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import {
  type KeyPoint,
  attestationIsStale,
  formatBytes,
  itemStampStatus,
  reattest,
  removeEvidence,
  updateEvidence,
} from '@rt-buddy/core';
import type { RootStack } from '../App';
import { friendlyDay, friendlyTime, kindOf } from '../format';
import { useEvidenceImage } from '../images';
import { caseSecrets, useCase } from '../state';
import { Body, Busy, Button, Card, Chip, Disclosure, PhotoPreview, Field, Heading, Notice, Screen, StampBadge, Title, useColors } from '../ui';

function ProofExplainer({ status, blocks, when }: { status: ReturnType<typeof itemStampStatus>; blocks?: string; when: string }) {
  if (status === 'confirmed')
    return <Body>Locked in{blocks ? ` Bitcoin block ${blocks}` : ' the Bitcoin network'}. Anyone can check this file has not changed since {when}.</Body>;
  if (status === 'pending') return <Body>Sent for timestamping. Bitcoin usually confirms it within a few hours.</Body>;
  return <Body>Not timestamped yet. Go back to the case and tap "Timestamp now".</Body>;
}

export function ItemScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'Item'>) {
  const { id, itemId } = route.params;
  const { manifest, reload, root, vault } = useCase(id);
  const c = useColors();
  const item = manifest?.items.find((i) => i.id === itemId);
  // Hooks run before the early returns below. The small preview shows first.
  const thumb = useEvidenceImage(vault, root, item, 'thumb');
  const full = useEvidenceImage(vault, root, item, 'full');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [significance, setSignificance] = useState('');
  const [points, setPoints] = useState<KeyPoint[]>([]);
  const [newAt, setNewAt] = useState('');
  const [newNote, setNewNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [timeError, setTimeError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setTitle(item.title);
    setDescription(item.description);
    setSignificance(item.significance);
    setPoints(item.keyPoints);
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!manifest) return <Screen><Busy label="Loading…" /></Screen>;
  if (!item) return <Screen><Notice tone="error">This item was not found. It may have been removed.</Notice></Screen>;

  const av = item.kind === 'video' || item.kind === 'audio';
  const k = kindOf(item.kind);
  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label);
    setMessage(null);
    try {
      const t = await fn();
      if (t) setMessage({ tone: 'success', text: t });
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
      setTimeError('Write the time like 01:23 (minutes:seconds) or 1:02:03.');
      return;
    }
    setPoints([...points, { at: newAt.trim(), note: newNote.trim() }]);
    setNewAt('');
    setNewNote('');
    setTimeError(null);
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
  const status = itemStampStatus(item);
  const when = `${friendlyDay(item.capturedAt, manifest.timeZone)}, ${friendlyTime(item.capturedAt, manifest.timeZone)}`;

  // Save stays in reach at the bottom, and its result shows right above it.
  const footer = (
    <>
      {busy ? <Busy label={busy} /> : null}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <Button label="Save" onPress={save} disabled={!!busy} />
    </>
  );

  return (
    <Screen footer={footer}>
      <Title>Evidence #{item.seq}</Title>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: -4, marginBottom: 6 }}>
        <Chip>
          {k.glyph} {k.word}
        </Chip>
        <Chip>🗓️ {when}</Chip>
      </View>
      {full ?? thumb ? <PhotoPreview uri={(full ?? thumb)!} label={`${k.word} for evidence ${item.seq}: ${item.title}`} /> : null}

      <Field label="Title" help="A few words. It becomes part of the file name." placeholder="Living room carpet stain" value={title} onChangeText={setTitle} />
      <Field label="What it shows" help="What will someone see or hear?" placeholder="Water stain on the carpet under the window." value={description} onChangeText={setDescription} multiline />
      <Field label="Why it matters" help="How does this help your side?" placeholder="Shows the leak was not fixed after I reported it." value={significance} onChangeText={setSignificance} multiline />

      {av ? (
        <>
          <Heading glyph="⏱️">Key moments</Heading>
          <Body muted>The RTB asks for the times of the important parts of a recording.</Body>
          {points.map((p, i) => (
            <View key={`${p.at}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: 14, paddingLeft: 12, paddingVertical: 6, paddingRight: 4 }}>
              <Text style={{ flex: 1, fontSize: 17, lineHeight: 24, color: c.fg }}>
                <Text style={{ fontVariant: ['tabular-nums'], fontWeight: '800', color: c.accent }}>{p.at}</Text> — {p.note || '(no note)'}
              </Text>
              <Pressable
                testID={`button-remove-time-code-${i}`}
                accessibilityRole="button"
                accessibilityLabel={`Remove time code ${p.at}`}
                onPress={() => setPoints(points.filter((_, j) => j !== i))}
                hitSlop={8}
                style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.dangerSoft : 'transparent' })}
              >
                <Text style={{ fontSize: 20, color: c.danger }}>✕</Text>
              </Pressable>
            </View>
          ))}
          <Card>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ width: 110 }}>
                <Field label="Time (mm:ss)" value={newAt} onChangeText={setNewAt} keyboardType="numbers-and-punctuation" placeholder="01:23" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="What happens at that time" value={newNote} onChangeText={setNewNote} placeholder="Landlord shouts" />
              </View>
            </View>
            {timeError ? <Notice tone="error">{timeError}</Notice> : null}
            <Button kind="secondary" label="Add time code" onPress={addPoint} />
          </Card>
        </>
      ) : null}

      <Heading glyph="🔒">Proof</Heading>
      <Card>
        <StampBadge status={status} />
        <ProofExplainer status={status} {...(blocks ? { blocks } : {})} when={when} />
        <Disclosure label="Technical details">
          <Body muted small>
            File: {item.original.originalName} · {formatBytes(item.original.size)}
          </Body>
          <Body muted small>SHA-256 fingerprint: {item.original.sha256}</Body>
          <Body muted small>
            Signed {item.attestations.length} time{item.attestations.length === 1 ? '' : 's'}
            {last ? ` · latest record ${last.uid.slice(0, 18)}…` : ''}
            {blocks ? ` · in Bitcoin block ${blocks}` : ''}
          </Body>
        </Disclosure>
      </Card>
      {attestationIsStale(item) ? (
        <Notice tone="info">The signed record has the earlier title or description. That is fine; sign again only if you want the record to match.</Notice>
      ) : null}
      {attestationIsStale(item) ? (
        <Button
          kind="secondary"
          glyph="✍️"
          label="Sign again with current text"
          onPress={() =>
            run('Signing…', async () => {
              await updateEvidence(vault.fs, root, item.id, { title, description, significance, keyPoints: points });
              await reattest(vault.fs, root, item.id, await caseSecrets(vault, id));
              return 'Signed. Timestamp it from the case screen.';
            })
          }
        />
      ) : null}

      <View style={{ height: 16 }} />
      <Button kind="danger" glyph="🗑️" label="Remove from case" onPress={confirmRemove} />
    </Screen>
  );
}
