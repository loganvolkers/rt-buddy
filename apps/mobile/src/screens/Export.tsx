import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Linking } from 'react-native';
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
import { caseSecrets, useCase } from '../state';
import { Body, Busy, Button, Heading, Notice, Screen, Title } from '../ui';

export function ExportScreen({ route }: NativeStackScreenProps<RootStack, 'Export'>) {
  const { id } = route.params;
  const { manifest, root, vault } = useCase(id);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  if (!manifest) return <Screen><Busy label="Loading…" /></Screen>;
  const issues: PackageIssue[] = checkPackage(manifest, defaultRules);
  const blocked = hasErrors(issues);
  const links = defaultRules.links;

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
      setMessage({ tone: 'info', text: `Package ${folder}.zip is ready. Save it to a USB drive or your files, then upload the numbered files yourself on the RTB Dispute Access Site.` });
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <Title>Evidence package</Title>
      <Body>
        The package is a zip with your evidence named and numbered for the RTB, a Digital Evidence Details summary (based on Form RTB-43), and a verification appendix that lets anyone
        check the proofs.
      </Body>

      <Heading>Checks</Heading>
      {issues.length === 0 ? <Notice>No problems found.</Notice> : null}
      {issues.map((i, n) => (
        <Notice key={n} tone={i.severity === 'error' ? 'error' : i.severity === 'warning' ? 'warning' : 'info'}>
          {i.severity === 'error' ? 'Fix: ' : i.severity === 'warning' ? 'Check: ' : ''}
          {i.message}
        </Notice>
      ))}
      {blocked ? <Body muted>You can still export a draft, but fix the items marked "Fix" before you submit.</Body> : null}

      {busy ? <Busy label={busy} /> : <Button label={blocked ? 'Export a draft package' : 'Export package'} onPress={exportNow} />}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      <Heading>Next steps</Heading>
      <Body>RT Buddy never logs in to the RTB or submits anything. You upload the files yourself, and give the other party an identical copy.</Body>
      <Button kind="secondary" label="RTB evidence rules (gov.bc.ca)" onPress={() => Linking.openURL(links.rtbEvidence!)} />
      <Button kind="secondary" label="RTB Dispute Access Site" onPress={() => Linking.openURL(links.disputeAccessSite!)} />
      <Button kind="secondary" label="Free help from TRAC" onPress={() => Linking.openURL(links.trac!)} />
    </Screen>
  );
}
