import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { defaultRules, importCaseBackup, loadCase, updateRtbDetails, verifyCase, writeCaseBackup } from '@rt-buddy/core';
import type { RootStack } from '../App';
import { caseRoot, caseSecrets, newCaseId, useVault } from '../state';
import { Body, Busy, Button, Field, Heading, Notice, Screen, Title } from '../ui';

export function RtbDetailsScreen({ route }: NativeStackScreenProps<RootStack, 'RtbDetails'>) {
  const { id } = route.params;
  const vault = useVault();
  const [fileNumber, setFileNumber] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void caseSecrets(vault, id).then((s) => {
      setFileNumber(s.rtbFileNumber ?? '');
      setAccessCode(s.disputeAccessCode ?? '');
      setBusy(false);
    });
  }, [vault, id]);

  const save = async () => {
    setBusy(true);
    await updateRtbDetails(vault.fs, caseRoot(id), { key: vault.key }, { rtbFileNumber: fileNumber, disputeAccessCode: accessCode });
    setBusy(false);
    setMessage('Saved (encrypted on this phone).');
  };

  return (
    <Screen>
      <Title>RTB details</Title>
      <Body muted>Both are stored encrypted. The file number is printed on your evidence summary. The access code never leaves this phone.</Body>
      {busy ? <Busy label="Loading…" /> : null}
      <Field label="RTB file number" value={fileNumber} onChangeText={setFileNumber} keyboardType="number-pad" />
      <Field label="Dispute access code" value={accessCode} onChangeText={setAccessCode} secureTextEntry={!show} autoCapitalize="none" />
      <Button kind="secondary" label={show ? 'Hide access code' : 'Show access code'} onPress={() => setShow(!show)} />
      <Button label="Save" onPress={save} disabled={busy} />
      {message ? <Notice>{message}</Notice> : null}
    </Screen>
  );
}

export function BackupScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'Backup'>) {
  const id = route.params?.id;
  const vault = useVault();
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  const backup = async () => {
    if (!id) return;
    if (pass.length < 8) return setMessage({ tone: 'error', text: 'Use a passphrase of at least 8 characters.' });
    if (pass !== pass2) return setMessage({ tone: 'error', text: 'The passphrases do not match.' });
    setBusy('Writing backup…');
    setMessage(null);
    try {
      for (const name of await vault.exports.list('/')) await vault.exports.remove(`/${name}`);
      const m = await loadCase(vault.fs, caseRoot(id));
      const name = `rt-buddy-backup-${m.updatedAt.slice(0, 10)}.zip`;
      await writeCaseBackup(vault.fs, caseRoot(id), { key: vault.key }, { fs: vault.exports, path: `/${name}` }, pass, { folderName: id });
      setBusy(null);
      await Sharing.shareAsync(vault.exports.uri(`/${name}`), { mimeType: 'application/zip', dialogTitle: 'Save the backup' });
      setMessage({ tone: 'info', text: 'Backup ready. Keep the passphrase: without it the RTB details and signing key cannot be restored.' });
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };

  const restore = async () => {
    setMessage(null);
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/zip', 'application/x-zip-compressed', '*/*'], copyToCacheDirectory: true });
    if (res.canceled || !res.assets[0]) return;
    setBusy('Unlocking and restoring… this can take a couple of minutes on a phone.');
    try {
      const newId = newCaseId();
      const m = await importCaseBackup(vault.readExternal(res.assets[0].uri), vault.fs, caseRoot(newId), pass, { key: vault.key });
      const ok = (await verifyCase(vault.fs, caseRoot(newId))).every((r) => r.ok);
      setBusy(null);
      setMessage({ tone: ok ? 'info' : 'error', text: `Restored "${m.title}" with ${m.items.length} items. ${ok ? 'Every file checks out.' : 'Some files did not verify — open the case to see which.'}` });
      navigation.replace('Case', { id: newId });
    } catch (e) {
      setBusy(null);
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <Screen
      footer={
        busy ? <Busy label={busy} /> : <Button label={id ? 'Create backup and share' : 'Choose backup file'} onPress={id ? backup : restore} />
      }
    >
      <Title>{id ? 'Back up this case' : 'Restore a case'}</Title>
      {id ? (
        <Body>
          Makes a zip of the whole case to save wherever you choose — Google Drive, a computer, a USB drive. The evidence inside is not encrypted; the RTB details and signing key are
          locked with the passphrase below. The same zip can be opened on a computer with the rtb command-line tool.
        </Body>
      ) : (
        <Body>Pick a backup zip made by RT Buddy on a phone or computer, and enter the passphrase it was made with.</Body>
      )}
      <Field label={id ? 'Backup passphrase' : 'Passphrase of the backup'} value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" />
      {id ? <Field label="Repeat passphrase" value={pass2} onChangeText={setPass2} secureTextEntry autoCapitalize="none" /> : null}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
    </Screen>
  );
}

export function AboutScreen({ navigation }: NativeStackScreenProps<RootStack, 'About'>) {
  const links = defaultRules.links;
  return (
    <Screen>
      <Title>Privacy and help</Title>
      <Heading>What stays on this phone</Heading>
      <Body>
        All evidence, notes, descriptions, your RTB file number and access code. They are stored encrypted with a key kept in the phone's secure hardware. There are no accounts, no
        servers of ours, and no analytics.
      </Body>
      <Heading>What leaves this phone</Heading>
      <Body>
        Only when you tap "Timestamp now" or "Check for Bitcoin confirmations": each item's SHA-256 fingerprint (a 64-character code that reveals nothing about the file) goes to public
        OpenTimestamps servers. Files leave only when you export a package or a backup and choose where to send it.
      </Body>
      <Heading>Not legal advice</Heading>
      <Body>RT Buddy helps you follow the Residential Tenancy Branch's evidence procedure. For advice about your situation, contact TRAC or a lawyer.</Body>
      <Button kind="secondary" label="Residential Tenancy Branch (gov.bc.ca)" onPress={() => Linking.openURL(links.rtbHome!)} />
      <Button kind="secondary" label="RTB evidence rules" onPress={() => Linking.openURL(links.rtbEvidence!)} />
      <Button kind="secondary" label="Tenant Resource & Advisory Centre (TRAC)" onPress={() => Linking.openURL(links.trac!)} />
      <Body muted>RT Buddy is free, open-source software (MIT licence).</Body>
      <Button kind="secondary" label="Diagnostics" hint="Checks this phone can process evidence" onPress={() => navigation.navigate('Diagnostics')} />
    </Screen>
  );
}
