import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import {
  type PackageIssue,
  checkPackage,
  defaultRules,
  exportPackage,
  hasErrors,
  packageFolderName,
  zipDirectory,
} from '@rt-buddy/core';
import type { RootStack } from '../App';
import { plural } from '../format';
import { caseSecrets, useCase } from '../state';
import { Body, Busy, Button, Card, Glyph, Heading, Notice, Row, Screen, Title, useColors } from '../ui';

const GROUPS = [
  { severity: 'error', title: 'Must fix', tone: 'error' },
  { severity: 'warning', title: 'Good to check', tone: 'warning' },
  { severity: 'info', title: 'Good to know', tone: 'info' },
] as const;

function Step({ n, children }: { n: number; children: string }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: c.accentFg, fontWeight: '800', fontSize: 16 }}>{n}</Text>
      </View>
      <Text style={{ flex: 1, fontSize: 17, lineHeight: 24, color: c.fg, paddingTop: 2 }}>{children}</Text>
    </View>
  );
}

export function ExportScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'Export'>) {
  const { id } = route.params;
  const { manifest, root, vault } = useCase(id);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  if (!manifest) return <Screen><Busy label="Loading…" /></Screen>;
  const issues: PackageIssue[] = checkPackage(manifest, defaultRules);
  const blocked = hasErrors(issues);
  const links = defaultRules.links;
  const count = (s: string) => issues.filter((i) => i.severity === s).length;

  const exportNow = async () => {
    setBusy('Building the package…');
    setMessage(null);
    try {
      // Exports are decrypted copies: clear old ones first so they never pile up.
      for (const name of await vault.exports.list('/')) await vault.exports.remove(`/${name}`);
      const secrets = await caseSecrets(vault, id);
      const now = new Date();
      const folder = packageFolderName(secrets.rtbFileNumber, now, manifest.timeZone);
      await exportPackage(vault.fs, root, { outDir: `/${folder}`, outFs: vault.exports, secrets, generatedAt: now, allowErrors: true });
      setBusy('Zipping…');
      await zipDirectory(vault.exports, `/${folder}`, `/${folder}.zip`, { rootName: folder, mtime: now });
      await vault.exports.remove(`/${folder}`);
      setBusy(null);
      await Sharing.shareAsync(vault.exports.uri(`/${folder}.zip`), { mimeType: 'application/zip', dialogTitle: 'Save or send the evidence package' });
      setMessage({ tone: 'success', text: `Package ${folder}.zip is ready. Save it to a USB drive or your files, then upload the numbered files yourself on the RTB Dispute Access Site.` });
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };

  const status = blocked
    ? { glyph: '✋', title: `${plural(count('error'), 'thing')} to fix first`, body: 'You can still make a draft to look at, but fix these before you submit.' }
    : count('warning')
      ? { glyph: '👀', title: `Almost ready — ${plural(count('warning'), 'thing')} to check`, body: 'Nothing blocks the package. Look at these first if you can.' }
      : { glyph: '🎉', title: 'Ready to export', body: `All ${plural(manifest.items.length, 'item')} pass the RTB evidence checks.` };

  return (
    <Screen>
      <Title subtitle="Your evidence, named and numbered the way the RTB asks.">Evidence package</Title>

      <Card tone={blocked || count('warning') ? 'accent' : 'ok'}>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
          <Glyph size={30}>{status.glyph}</Glyph>
          <View style={{ flex: 1, gap: 2 }}>
            <Body bold>{status.title}</Body>
            <Body>{status.body}</Body>
          </View>
        </View>
      </Card>

      {GROUPS.map((g) => {
        const list = issues.filter((i) => i.severity === g.severity);
        if (!list.length) return null;
        return (
          <View key={g.severity} style={{ gap: 8 }}>
            <Heading>{g.title}</Heading>
            {list.map((i, n) => (
              <Notice key={n} tone={g.tone} {...(i.itemId ? { action: { label: `Open item ${i.seq}`, onPress: () => navigation.navigate('Item', { id, itemId: i.itemId! }) } } : {})}>
                {i.message}
              </Notice>
            ))}
          </View>
        );
      })}

      <View style={{ height: 8 }} />
      {busy ? <Busy label={busy} /> : <Button label={blocked ? 'Export a draft package' : 'Export package'} onPress={exportNow} />}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <Body muted small>
        Inside: your numbered files, a Digital Evidence Details summary (like Form RTB-43), and a guide that lets anyone check the proofs.
      </Body>

      <Heading glyph="🧭">What to do next</Heading>
      <Card>
        <View style={{ gap: 12 }}>
          <Step n={1}>Save the zip to your files or a USB drive.</Step>
          <Step n={2}>Upload the numbered files yourself on the RTB Dispute Access Site.</Step>
          <Step n={3}>Give the other party an identical copy.</Step>
        </View>
      </Card>
      <Body muted small>
        RT Buddy never logs in to the RTB or sends anything for you.
      </Body>
      <Row external glyph="🌐" title="RTB Dispute Access Site" onPress={() => Linking.openURL(links.disputeAccessSite!)} />
      <Row external glyph="📘" title="RTB evidence rules (gov.bc.ca)" onPress={() => Linking.openURL(links.rtbEvidence!)} />
      <Row external glyph="🤝" title="Free help from TRAC" onPress={() => Linking.openURL(links.trac!)} />
    </Screen>
  );
}
