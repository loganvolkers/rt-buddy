import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ResolvedSharePayload } from 'expo-sharing';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { type CorrespondenceChannel, type CorrespondenceDirection, type EvidenceKind, type TenancyDetails, addMessage, createCase, guessKind } from '@rt-buddy/core';
import type { RootStack } from '../App';
import { checkPastWhen, plural, timeFromFileName, whenInput } from '../format';
import { useShareInbox } from '../share-inbox';
import { caseRoot, caseSecrets, importFile, newCaseId, useCases, useVault } from '../state';
import { Body, Busy, Button, Card, Choices, Field, Glyph, Heading, Notice, Preview, Screen, Title, useColors } from '../ui';
import { IssueTypePicker } from './Landlord';

/** What one shared item will become. */
interface Incoming {
  kind: 'text' | 'file';
  text?: string;
  uri?: string;
  name?: string;
  mimeType?: string | null;
  isUrl?: boolean;
}

export function toIncoming(p: ResolvedSharePayload, n: number): Incoming {
  if (p.contentType === 'text' || p.shareType === 'text' || (p.shareType === 'url' && !p.contentUri)) {
    return { kind: 'text', text: p.value, isUrl: p.shareType === 'url' };
  }
  if (p.contentType === 'website') return { kind: 'text', text: p.value, isUrl: true };
  const name = p.originalName || `shared-${n + 1}${p.contentMimeType?.startsWith('image/') ? '.png' : ''}`;
  return { kind: 'file', uri: p.contentUri ?? p.value, name, mimeType: p.contentMimeType ?? p.mimeType ?? null };
}

function guessChannel(items: Incoming[]): CorrespondenceChannel {
  if (items.some((i) => i.mimeType === 'message/rfc822' || i.mimeType === 'application/pdf')) return 'email';
  if (items.some((i) => /whatsapp/i.test(i.name ?? '') || /^\[?\d{1,4}[/.-]\d{1,2}[/.-]\d{2,4},? \d{1,2}:\d{2}/m.test(i.text ?? ''))) return 'whatsapp';
  return 'text';
}

const NEW = '__new__';

export function ShareIntoScreen({ navigation }: NativeStackScreenProps<RootStack, 'ShareInto'>) {
  const vault = useVault();
  const c = useColors();
  const { cases } = useCases();
  const share = useShareInbox();
  const items = share.resolvedSharedPayloads.map(toIncoming);
  const [target, setTarget] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState('repair');
  const [direction, setDirection] = useState<CorrespondenceDirection>('from-landlord');
  const [channel, setChannel] = useState<CorrespondenceChannel | null>(null);
  const [when, setWhen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // If saving stops part-way (for example the phone is full), a retry must not
  // add the same items twice or make a second case. Imported files are deleted
  // from the cache, so they could not be read again anyway.
  const saved = useRef<{ caseId?: string; done: Set<number> }>({ done: new Set() });
  const [error, setError] = useState<string | null>(null);

  // Defaults once the shared items are known: the latest case, a guess at the channel and time.
  useEffect(() => {
    if (cases && target === null) setTarget(cases[0]?.id ?? NEW);
  }, [cases, target]);
  useEffect(() => {
    if (!items.length) return;
    if (channel === null) setChannel(guessChannel(items));
    if (when === null) setWhen(whenInput(items.map((i) => timeFromFileName(i.name ?? '')).find(Boolean) ?? new Date()));
  }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const discard = () => {
    share.clearSharedPayloads();
    navigation.navigate('Cases');
  };

  const save = async () => {
    const checked = checkPastWhen(when ?? '');
    if ('error' in checked) return setError(checked.error);
    const at = checked.at;
    if (target === NEW && !newTitle.trim() && !saved.current.caseId) return setError('Give the new problem a short name.');
    setBusy('Saving and signing…');
    setError(null);
    try {
      let id = saved.current.caseId ?? target!;
      if (id === NEW) {
        id = newCaseId();
        let tenancy: TenancyDetails | undefined;
        const previous = cases?.find((x) => x.manifest.hasTenancyDetails);
        if (previous) tenancy = (await caseSecrets(vault, previous.id)).tenancy;
        await createCase(vault.fs, caseRoot(id), { title: newTitle, issueType: newType, ...(tenancy ? { tenancy } : {}) }, { key: vault.key });
      }
      saved.current.caseId = id;
      const correspondence = { direction, channel: channel ?? 'text', counterpart: direction === 'other' ? 'Other' : 'Landlord', at: at.toISOString(), status: direction === 'from-landlord' ? ('received' as const) : ('sent' as const) };
      for (const [n, item] of items.entries()) {
        if (saved.current.done.has(n)) continue;
        if (item.kind === 'text') {
          await addMessage(vault.fs, caseRoot(id), { direction, channel: correspondence.channel, at, text: item.text ?? '' }, await caseSecrets(vault, id));
        } else {
          // Pictures shared as correspondence are almost always screenshots of a conversation.
          const kind: EvidenceKind = guessKind(item.name ?? '') === 'photo' ? 'screenshot' : guessKind(item.name ?? '');
          await importFile(vault, id, { uri: item.uri!, name: item.name!, mimeType: item.mimeType ?? null }, { kind, capturedAt: at, correspondence });
        }
        saved.current.done.add(n);
      }
      // The shared copies sit unencrypted in the app's cache: delete them now.
      share.clearSharedPayloads();
      navigation.reset({ index: 1, routes: [{ name: 'Cases' }, { name: 'Case', params: { id } }] });
    } catch (e) {
      const done = saved.current.done.size;
      setError(`${e instanceof Error ? e.message : String(e)}${done ? ` ${plural(done, 'item was', 'items were')} saved; Save again adds the rest.` : ''}`);
      setBusy(null);
    }
  };

  if (share.isResolving || cases === null) return <Screen><Busy label="Opening what you shared…" /></Screen>;
  if (share.error) return <Screen><Notice tone="error">{`Could not read what was shared: ${share.error.message}`}</Notice></Screen>;
  if (!items.length) {
    return (
      <Screen>
        <Title>Nothing to add</Title>
        <Body>Share a message, screenshot, email or PDF to RT Buddy from another app, and it will appear here.</Body>
        <Button label="Go to my cases" onPress={() => navigation.navigate('Cases')} />
      </Screen>
    );
  }

  const files = items.filter((i) => i.kind === 'file');
  const texts = items.filter((i) => i.kind === 'text');
  return (
    <Screen
      footer={
        busy ? (
          <Busy label={busy} />
        ) : (
          <View style={{ gap: 8 }}>
            <Button label="Save to RT Buddy" onPress={() => void save()} />
            <Button kind="quiet" label="Don't save" onPress={discard} />
          </View>
        )
      }
    >
      <Title subtitle="It will be locked on this phone, signed and timestamped like your photos.">Add to RT Buddy</Title>
      <Card>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Glyph size={26}>{files.length ? '🖼️' : '💬'}</Glyph>
          <Text style={{ flex: 1, fontSize: 17, fontWeight: '700', color: c.fg }}>
            {[files.length ? plural(files.length, 'file') : '', texts.length ? plural(texts.length, 'message') : ''].filter(Boolean).join(' and ')}
          </Text>
        </View>
        {files.map((f) => (
          <Body key={f.uri} muted small>
            {f.name}
          </Body>
        ))}
      </Card>
      {texts.map((t, n) => (
        <Preview key={n} label="Shared text">
          {t.text!.length > 600 ? `${t.text!.slice(0, 600)}…` : t.text!}
        </Preview>
      ))}
      {texts.some((t) => t.isUrl) ? <Notice tone="warning">A web link on its own is not accepted as RTB evidence. Save a screenshot or PDF of the page too.</Notice> : null}

      <Choices
        label="Who was it from?"
        options={[
          { value: 'from-landlord', label: 'From my landlord', glyph: '📥' },
          { value: 'to-landlord', label: 'Me to my landlord', glyph: '📤' },
          { value: 'other', label: 'Someone else', glyph: '👥' },
        ]}
        value={direction}
        onChange={setDirection}
      />
      <Choices
        label="How was it sent?"
        options={[
          { value: 'text', label: 'Text' },
          { value: 'email', label: 'Email' },
          { value: 'whatsapp', label: 'WhatsApp' },
          { value: 'portal', label: 'Landlord portal' },
          { value: 'other', label: 'Other' },
        ]}
        value={channel ?? 'text'}
        onChange={setChannel}
      />
      <Field label="When was it sent?" help="Year-month-day and time, for example 2026-11-14 15:05" value={when ?? ''} onChangeText={setWhen} />

      <Heading>Which problem is it about?</Heading>
      <Choices
        label="Case"
        options={[...(cases ?? []).map((x) => ({ value: x.id, label: x.manifest.title })), { value: NEW, label: 'A new problem', glyph: '➕' }]}
        value={target ?? NEW}
        onChange={setTarget}
      />
      {target === NEW ? (
        <>
          <Field label="Name for this problem" help='A few words, for example "Bathroom sink leaking"' value={newTitle} onChangeText={setNewTitle} />
          <IssueTypePicker value={newType} onChange={setNewType} />
        </>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </Screen>
  );
}
