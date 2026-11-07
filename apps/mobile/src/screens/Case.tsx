import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Fragment, useCallback, useLayoutEffect, useState } from 'react';
import { type EvidenceItem, DEFAULT_OTS_CONFIG, formatBytes, itemStampStatus, localDate, stampCase, upgradeCase } from '@rt-buddy/core';
import type { RootStack } from '../App';
import { importFile, useCase } from '../state';
import { appFetch } from '../vault';
import { Body, Busy, Button, Card, Heading, Notice, Screen, StampBadge, Title } from '../ui';

const KIND: Record<string, string> = { photo: 'Photo', video: 'Video', audio: 'Audio', document: 'Document', screenshot: 'Screenshot', note: 'Note', link: 'Web link' };

function stamp(d: Date) {
  return d.toISOString().replace(/[-:]/g, '').slice(0, 15);
}

export function CaseScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'Case'>) {
  const { id } = route.params;
  const { manifest, reload, root, vault, error } = useCase(id);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'info' | 'error' | 'warning'; text: string } | null>(null);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  useLayoutEffect(() => {
    if (manifest) navigation.setOptions({ title: manifest.title });
  }, [navigation, manifest]);

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label);
    setMessage(null);
    try {
      const text = await fn();
      if (text) setMessage({ tone: 'info', text });
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
      await reload();
    }
  };

  const capture = (media: 'images' | 'videos') =>
    run(media === 'images' ? 'Saving photo…' : 'Saving video…', async () => {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return 'Camera permission is needed to capture evidence.';
      const res = await ImagePicker.launchCameraAsync({ mediaTypes: [media], quality: 1, allowsEditing: false, exif: false });
      if (res.canceled || !res.assets[0]) return;
      const a = res.assets[0];
      const now = new Date();
      const item = await importFile(
        vault,
        id,
        { uri: a.uri, name: a.fileName ?? `${media === 'images' ? 'photo' : 'video'}-${stamp(now)}.${media === 'images' ? 'jpg' : 'mp4'}`, mimeType: a.mimeType ?? null },
        { kind: media === 'images' ? 'photo' : 'video', capturedNow: true, title: media === 'images' ? 'Photo' : 'Video' },
      );
      navigation.navigate('Item', { id, itemId: item.id });
    });

  const importGallery = () =>
    run('Importing…', async () => {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, quality: 1, exif: false });
      if (res.canceled) return;
      for (const a of res.assets) {
        await importFile(vault, id, { uri: a.uri, name: a.fileName ?? `import-${stamp(new Date())}`, mimeType: a.mimeType ?? null }, {});
      }
      return `Imported ${res.assets.length} item(s). Add a description to each one.`;
    });

  const importFiles = () =>
    run('Importing…', async () => {
      const res = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true });
      if (res.canceled) return;
      for (const a of res.assets) {
        await importFile(vault, id, { uri: a.uri, name: a.name, mimeType: a.mimeType ?? null, lastModified: a.lastModified }, {});
      }
      return `Imported ${res.assets.length} file(s). Add a description to each one.`;
    });

  const stampNow = () =>
    run('Sending fingerprints to OpenTimestamps…', async () => {
      const r = await stampCase(vault.fs, root, appFetch, DEFAULT_OTS_CONFIG);
      if (r.failed.length && !r.stamped) throw new Error(`Could not reach the timestamp servers. Your evidence is safe; try again when online. (${r.failed[0]!.error})`);
      return `Timestamped ${r.stamped} item(s). Bitcoin confirmation usually takes a few hours.`;
    });

  const checkConfirmations = () =>
    run('Checking for Bitcoin confirmations…', async () => {
      const r = await upgradeCase(vault.fs, root, appFetch, DEFAULT_OTS_CONFIG);
      return `${r.confirmed} newly confirmed, ${r.stillPending} still pending.`;
    });

  if (error) return <Screen><Notice tone="error">{error}</Notice></Screen>;
  if (!manifest) return <Screen><Busy label="Opening case…" /></Screen>;

  const timeline = [...manifest.items].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  const unstamped = manifest.items.filter((i) => itemStampStatus(i) === 'unstamped').length;
  const pending = manifest.items.filter((i) => itemStampStatus(i) === 'pending').length;
  let lastDay = '';

  return (
    <Screen>
      <Title>{manifest.title}</Title>
      {busy ? <Busy label={busy} /> : null}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      <Heading>Add evidence</Heading>
      <Button label="Take a photo" onPress={() => capture('images')} disabled={!!busy} />
      <Button label="Record a video" onPress={() => capture('videos')} disabled={!!busy} />
      <Button label="Record audio" onPress={() => navigation.navigate('Audio', { id })} disabled={!!busy} />
      <Button label="Write a note" onPress={() => navigation.navigate('Note', { id })} disabled={!!busy} />
      <Button kind="secondary" label="Import photos, screenshots or videos" onPress={importGallery} disabled={!!busy} />
      <Button kind="secondary" label="Import a file (PDF, document, email)" onPress={importFiles} disabled={!!busy} />

      <Heading>Proof</Heading>
      <Body muted>
        Timestamping sends only each item's SHA-256 fingerprint to public OpenTimestamps servers — never the files. {unstamped} not timestamped, {pending} waiting for Bitcoin.
      </Body>
      <Button kind="secondary" label="Timestamp now" hint="Sends fingerprints only" onPress={stampNow} disabled={!!busy || unstamped === 0} />
      <Button kind="secondary" label="Check for Bitcoin confirmations" onPress={checkConfirmations} disabled={!!busy || pending === 0} />

      <Heading>Timeline</Heading>
      {timeline.length === 0 ? <Notice>No evidence yet.</Notice> : null}
      {timeline.map((item: EvidenceItem) => {
        const day = localDate(item.capturedAt, manifest.timeZone);
        const header = day !== lastDay ? <Body muted>{day}</Body> : null;
        lastDay = day;
        const missing = [!item.description && 'description', !item.significance && 'why it matters'].filter(Boolean);
        return (
          <Fragment key={item.id}>
            {header}
            <Card label={`Evidence ${item.seq}, ${item.title}`} onPress={() => navigation.navigate('Item', { id, itemId: item.id })}>
              <Body>
                #{item.seq} · {item.title}
              </Body>
              <Body muted>
                {KIND[item.kind] ?? item.kind} · {formatBytes(item.original.size)}
              </Body>
              {missing.length ? <Body muted>Needs: {missing.join(', ')}</Body> : null}
              <StampBadge status={itemStampStatus(item)} />
            </Card>
          </Fragment>
        );
      })}

      <Heading>Prepare for the RTB</Heading>
      <Button label="Check and export evidence package" onPress={() => navigation.navigate('Export', { id })} disabled={!!busy} />
      <Button kind="secondary" label="RTB file number and access code" onPress={() => navigation.navigate('RtbDetails', { id })} />
      <Button kind="secondary" label="Back up this case" onPress={() => navigation.navigate('Backup', { id })} />
    </Screen>
  );
}
