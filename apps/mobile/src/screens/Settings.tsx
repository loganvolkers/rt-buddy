import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { defaultRules, importCaseBackup, loadCase, updateRtbDetails, verifyCase, writeCaseBackup } from '@rt-buddy/core';
import type { RootStack } from '../App';
import { caseRoot, caseSecrets, newCaseId, useVault } from '../state';
import { Body, Busy, Button, Card, Field, Heading, Notice, Row, Screen, Title } from '../ui';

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
    setMessage('Saved and locked on this phone.');
  };

  return (
    <Screen>
      <Title subtitle="From your Notice of Dispute Resolution Proceeding.">RTB details</Title>
      <Notice>Both are locked on this phone. The file number is printed on your evidence summary. The access code never leaves this phone.</Notice>
      {busy ? <Busy label="Loading…" /> : null}
      <Field label="RTB file number" value={fileNumber} onChangeText={setFileNumber} keyboardType="number-pad" />
      <Field label="Dispute access code" value={accessCode} onChangeText={setAccessCode} secureTextEntry={!show} autoCapitalize="none" />
      <Button kind="quiet" glyph={show ? '🙈' : '👁️'} label={show ? 'Hide access code' : 'Show access code'} onPress={() => setShow(!show)} />
      <Button label="Save" onPress={save} disabled={busy} />
      {message ? <Notice tone="success">{message}</Notice> : null}
    </Screen>
  );
}

export function BackupScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'Backup'>) {
  const id = route.params?.id;
  const vault = useVault();
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const backup = async () => {
    if (!id) return;
    if (pass.length < 8) return setMessage({ tone: 'error', text: 'The passphrase is too short. Use at least 8 characters — a short sentence is easy to remember.' });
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
      setMessage({ tone: 'success', text: 'Backup ready. Keep the passphrase somewhere safe: without it the RTB details and signing key cannot be restored.' });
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
      setMessage({ tone: ok ? 'success' : 'error', text: `Restored "${m.title}" with ${m.items.length} items. ${ok ? 'Every file checks out.' : 'Some files did not verify — open the case to see which.'}` });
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
        <>
          <Body>Makes one zip file of the whole case. Save it somewhere safe — Google Drive, a computer, or a USB drive.</Body>
          <Card>
            <Body small>🔓 The photos, notes and recordings inside are not locked.</Body>
            <Body small>🔒 The RTB details and signing key are locked with the passphrase below.</Body>
            <Body small>💻 The same zip also opens on a computer with the rtb command-line tool.</Body>
          </Card>
        </>
      ) : (
        <Body>Pick a backup zip made by RT Buddy on a phone or computer, and enter the passphrase it was made with.</Body>
      )}
      <Field label={id ? 'Backup passphrase' : 'Passphrase of the backup'} {...(id ? { help: 'At least 8 characters. A short sentence works well.' } : {})} value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" />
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
      <Heading glyph="📱">What stays on this phone</Heading>
      <Body>
        All evidence, notes, descriptions, your RTB file number and access code. They are locked with a key kept in the phone's secure hardware. There are no accounts, no servers
        of ours, and no tracking.
      </Body>
      <Heading glyph="📡">What leaves this phone</Heading>
      <Body>
        Only when you tap "Timestamp now" or "Check for Bitcoin confirmations": a fingerprint code for each item (64 letters and numbers that reveal nothing about the file) goes to
        public OpenTimestamps servers. Files leave only when you export a package or a backup and choose where to send it.
      </Body>
      <Heading glyph="⚖️">Not legal advice</Heading>
      <Body>RT Buddy helps you follow the Residential Tenancy Branch's evidence procedure. For advice about your situation, contact TRAC or a lawyer.</Body>
      <Row external glyph="🤝" title="Tenant Resource & Advisory Centre (TRAC)" subtitle="Free help for tenants" onPress={() => Linking.openURL(links.trac!)} />
      <Row external glyph="🏛️" title="Residential Tenancy Branch (gov.bc.ca)" onPress={() => Linking.openURL(links.rtbHome!)} />
      <Row external glyph="📘" title="RTB evidence rules" onPress={() => Linking.openURL(links.rtbEvidence!)} />
      <Heading glyph="🔧">For tech help</Heading>
      <Row glyph="🩺" title="Diagnostics" subtitle="Checks this phone can process evidence" onPress={() => navigation.navigate('Diagnostics')} />
      <Body muted small>
        RT Buddy is free, open-source software (MIT licence).
      </Body>
    </Screen>
  );
}
