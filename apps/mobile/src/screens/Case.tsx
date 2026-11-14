import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Fragment, useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { type CaseManifest, DIRECTION_LABEL, type EvidenceItem, itemStampStatus, stampCase, upgradeCase } from '@rt-buddy/core';
import type { RootStack } from '../App';
import { type NextStep, friendlyDay, friendlyTime, kindOf, missingDetails, nextStep, plural, stampCounts } from '../format';
import { useEvidenceImage } from '../images';
import { importFile, useCase } from '../state';
import { IssueCard, type IssueActions } from './Issue';
import type { Vault } from '../vault';
import { ActionTile, Body, Busy, Button, Card, Chip, Glyph, Grid, Thumb, Heading, Meter, Notice, Row, Screen, StampBadge, Title, useColors } from '../ui';

function stamp(d: Date) {
  return d.toISOString().replace(/[-:]/g, '').slice(0, 15);
}

type Actions = { finish: (item: EvidenceItem) => void; stampNow: () => void; check: () => void; busy: boolean };

/** One friendly card that always says what to do next. */
function NextStepCard({ step, actions }: { step: NextStep; actions: Actions }) {
  const c = useColors();
  const content = (() => {
    switch (step.kind) {
      case 'empty':
        return { glyph: '👋', title: 'Add your first evidence', body: 'Take a photo, record a video or sound, or write down what happened. Pick one below.' };
      case 'finish':
        return {
          glyph: '✏️',
          title: `Finish #${step.item.seq}: ${step.item.title}`,
          body: `Add ${step.missing.join(' and ')}. The RTB asks for this for every item.`,
          button: <Button label={`Finish item ${step.item.seq}`} onPress={() => actions.finish(step.item)} disabled={actions.busy} />,
        };
      case 'stamp':
        return {
          glyph: '🕒',
          title: `Timestamp ${plural(step.count, 'new item')}`,
          body: 'A timestamp proves your evidence existed today and has not changed since. Only a code made from each file is sent — never the file.',
          button: <Button label="Timestamp now" hint="Sends fingerprints only, never your files" onPress={actions.stampNow} disabled={actions.busy} />,
        };
      case 'wait':
        return {
          glyph: '⏳',
          title: 'Waiting for confirmation',
          body: `${plural(step.count, 'timestamp')} will be confirmed in the Bitcoin network, usually within a few hours. Come back later and check.`,
          button: <Button kind="secondary" label="Check for Bitcoin confirmations" onPress={actions.check} disabled={actions.busy} />,
        };
      case 'ready':
        return { glyph: '🎉', title: 'Everything is ready', body: 'Every item is described and its timestamp is confirmed. You can make your evidence package.' };
    }
  })();
  return (
    <Card tone={step.kind === 'ready' ? 'ok' : 'accent'}>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
        <Glyph size={28}>{content.glyph}</Glyph>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 13, fontWeight: '800', letterSpacing: 1, color: step.kind === 'ready' ? c.ok : c.accent }}>{step.kind === 'ready' ? 'ALL DONE' : 'NEXT STEP'}</Text>
          <Body bold>{content.title}</Body>
          <Body>{content.body}</Body>
        </View>
      </View>
      {'button' in content && content.button ? <View style={{ marginTop: 8 }}>{content.button}</View> : null}
    </Card>
  );
}

function ProofSummary({ manifest, step, actions }: { manifest: CaseManifest; step: NextStep; actions: Actions }) {
  const c = useColors();
  const n = stampCounts(manifest);
  if (manifest.items.length === 0) return null;
  return (
    <Card>
      <Meter
        parts={[
          { value: n.confirmed, color: c.ok },
          { value: n.pending, color: c.warn },
          { value: n.unstamped, color: 'transparent' },
        ]}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 2 }}>
        {n.confirmed ? <Text style={{ fontSize: 17, color: c.ok, fontWeight: '700' }}>✓ {n.confirmed} confirmed</Text> : null}
        {n.pending ? <Text style={{ fontSize: 17, color: c.warn, fontWeight: '700' }}>⏳ {n.pending} waiting</Text> : null}
        {n.unstamped ? <Text style={{ fontSize: 17, color: c.muted, fontWeight: '700' }}>○ {n.unstamped} not yet</Text> : null}
      </View>
      <Body muted small>
        Timestamps prove when each item existed. Only a fingerprint code is sent to public OpenTimestamps servers — never your files.
      </Body>
      {/* The next-step card already offers one of these; offer the other here only when it applies. */}
      {n.unstamped > 0 && step.kind !== 'stamp' ? <Button kind="secondary" label="Timestamp now" hint="Sends fingerprints only" onPress={actions.stampNow} disabled={actions.busy} /> : null}
      {n.pending > 0 && step.kind !== 'wait' ? <Button kind="quiet" label="Check for Bitcoin confirmations" onPress={actions.check} disabled={actions.busy} /> : null}
    </Card>
  );
}

function TimelineCard({ item, timeZone, onPress, vault, root }: { item: EvidenceItem; timeZone: string; onPress: () => void; vault: Vault; root: string }) {
  const c = useColors();
  const k = kindOf(item.kind);
  const thumb = useEvidenceImage(vault, root, item, 'thumb');
  const missing = missingDetails(item);
  return (
    <Card label={`Evidence ${item.seq}, ${item.title}`} onPress={onPress}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <Thumb uri={thumb} glyph={k.glyph} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', color: c.fg }}>
            #{item.seq} · {item.title}
          </Text>
          <Body muted small>
            {k.word} · {friendlyTime(item.capturedAt, timeZone)}
          </Body>
        </View>
        <Text aria-hidden style={{ fontSize: 26, color: c.muted }}>
          ›
        </Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
        {item.correspondence ? <Chip>{item.correspondence.direction === 'from-landlord' ? '📥' : item.correspondence.direction === 'to-landlord' ? '📤' : '👥'} {DIRECTION_LABEL[item.correspondence.direction]}</Chip> : null}
        <StampBadge status={itemStampStatus(item)} />
        {missing.length ? <Chip tone="warning">✏️ Add {missing.join(', ')}</Chip> : null}
      </View>
    </Card>
  );
}

export function CaseScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'Case'>) {
  const { id } = route.params;
  const { manifest, reload, root, vault, error } = useCase(id);
  const c = useColors();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'info' | 'success' | 'error' | 'warning'; text: string } | null>(null);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label);
    setMessage(null);
    try {
      const text = await fn();
      if (text) setMessage({ tone: 'success', text });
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
      if (!perm.granted) throw new Error('RT Buddy needs the camera to take evidence photos. Allow it in your phone settings, then try again.');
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
      return `Added ${plural(res.assets.length, 'item')}. Next, describe each one.`;
    });

  const importFiles = () =>
    run('Importing…', async () => {
      const res = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true });
      if (res.canceled) return;
      for (const a of res.assets) {
        await importFile(vault, id, { uri: a.uri, name: a.name, mimeType: a.mimeType ?? null, lastModified: a.lastModified }, {});
      }
      return `Added ${plural(res.assets.length, 'file')}. Next, describe each one.`;
    });

  const stampNow = () =>
    run('Sending fingerprints to OpenTimestamps…', async () => {
      const r = await stampCase(vault.fs, root, vault.fetch, vault.ots);
      if (r.failed.length && !r.stamped) throw new Error(`Could not reach the timestamp servers. Your evidence is safe — try again when you are online. (${r.failed[0]!.error})`);
      return `Timestamped ${plural(r.stamped, 'item')}. Bitcoin usually confirms within a few hours.`;
    });

  const checkConfirmations = () =>
    run('Checking for Bitcoin confirmations…', async () => {
      const r = await upgradeCase(vault.fs, root, vault.fetch, vault.ots);
      return r.confirmed ? `${r.confirmed} newly confirmed, ${r.stillPending} still pending.` : `${r.confirmed} newly confirmed, ${r.stillPending} still pending. That is normal — check again in an hour or two.`;
    });

  if (error) return <Screen><Notice tone="error">{error}</Notice></Screen>;
  if (!manifest) return <Screen><Busy label="Opening case…" /></Screen>;

  const timeline = [...manifest.items].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  const step = nextStep(manifest);
  const actions: Actions = { finish: (item) => navigation.navigate('Item', { id, itemId: item.id }), stampNow, check: checkConfirmations, busy: !!busy };
  const issueActions: IssueActions = {
    compose: (templateId) => navigation.navigate('Compose', templateId ? { id, templateId } : { id }),
    logMessage: () => navigation.navigate('LogMessage', { id }),
    logCall: (emergency) => navigation.navigate('LogCall', emergency ? { id, emergency: true } : { id }),
    exportPackage: () => navigation.navigate('Export', { id }),
    rtbDetails: () => navigation.navigate('RtbDetails', { id }),
    run: (label, fn) => void run(label, fn),
    busy: !!busy,
  };
  let lastDay = '';

  return (
    <Screen>
      <Title subtitle={manifest.items.length ? `${plural(manifest.items.length, 'piece')} of evidence` : 'No evidence yet'}>{manifest.title}</Title>
      {manifest.issue ? <IssueCard manifest={manifest} vault={vault} id={id} actions={issueActions} /> : null}
      {busy ? <Busy label={busy} /> : null}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {manifest.issue && manifest.items.length === 0 ? null : <NextStepCard step={step} actions={actions} />}

      <Heading>Add evidence</Heading>
      <Grid>
        <ActionTile glyph="📷" label="Photo" name="Take a photo" onPress={() => capture('images')} disabled={!!busy} />
        <ActionTile glyph="🎥" label="Video" name="Record a video" onPress={() => capture('videos')} disabled={!!busy} />
        <ActionTile glyph="🎙️" label="Audio" name="Record audio" onPress={() => navigation.navigate('Audio', { id })} disabled={!!busy} />
        <ActionTile glyph="📝" label="Note" name="Write a note" onPress={() => navigation.navigate('Note', { id })} disabled={!!busy} />
        <ActionTile glyph="💬" label="Message" name="Log a message" onPress={() => navigation.navigate('LogMessage', { id })} disabled={!!busy} />
        <ActionTile glyph="📞" label="Call" name="Log a phone call" onPress={() => navigation.navigate('LogCall', { id })} disabled={!!busy} />
      </Grid>
      <Row glyph="🖼️" title="Import from gallery" subtitle="Photos, screenshots or videos you already have" onPress={importGallery} />
      <Row glyph="📎" title="Import a file" subtitle="PDF, document, or a saved email" onPress={importFiles} />

      <Heading glyph="🏠">Your landlord</Heading>
      <Row glyph="✉️" title="Write to your landlord" subtitle="TRAC template letters, filled in for you" onPress={() => navigation.navigate('Compose', { id })} />
      <Row glyph="🪪" title="Your tenancy details" subtitle={manifest.hasTenancyDetails ? 'Names and addresses for letters' : 'Add names and addresses once, for every letter'} onPress={() => navigation.navigate('Tenancy', { id })} />
      <Body muted small>
        Tip: in Gmail, Messages or WhatsApp, use Share to send a message, screenshot or PDF straight to RT Buddy.
      </Body>

      {timeline.length ? <Heading>Timeline</Heading> : null}
      {timeline.map((item: EvidenceItem) => {
        const day = friendlyDay(item.capturedAt, manifest.timeZone);
        const header =
          day !== lastDay ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} />
              <Text style={{ fontSize: 15, fontWeight: '700', color: c.muted }}>{day}</Text>
            </View>
          ) : null;
        lastDay = day;
        return (
          <Fragment key={item.id}>
            {header}
            <TimelineCard item={item} timeZone={manifest.timeZone} vault={vault} root={root} onPress={() => navigation.navigate('Item', { id, itemId: item.id })} />
          </Fragment>
        );
      })}

      {manifest.items.length ? (
        <>
          <Heading glyph="🔒">Proof</Heading>
          <ProofSummary manifest={manifest} step={step} actions={actions} />
        </>
      ) : null}

      <Heading glyph="📦">Prepare for the RTB</Heading>
      <Button label="Check and export evidence package" onPress={() => navigation.navigate('Export', { id })} disabled={!!busy} />
      <Row glyph="🔑" title="RTB file number and access code" onPress={() => navigation.navigate('RtbDetails', { id })} />
      <Row glyph="💾" title="Back up this case" subtitle="Keep a copy safe in case you lose this phone" onPress={() => navigation.navigate('Backup', { id })} />
    </Screen>
  );
}
