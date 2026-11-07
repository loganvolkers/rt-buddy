import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useState } from 'react';
import { createCase, itemStampStatus, localDate } from '@rt-buddy/core';
import type { RootStack } from '../App';
import { caseRoot, newCaseId, useCases, useVault } from '../state';
import { Body, Busy, Button, Card, Field, Heading, Notice, Screen, Title } from '../ui';

export function CasesScreen({ navigation }: NativeStackScreenProps<RootStack, 'Cases'>) {
  const { cases, reload } = useCases();
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  return (
    <Screen>
      <Title>Your cases</Title>
      <Body muted>Everything stays on this phone. RT Buddy helps you organise evidence for the BC Residential Tenancy Branch. It is not legal advice.</Body>
      <Button label="Start a new case" onPress={() => navigation.navigate('NewCase')} />
      {cases === null ? <Busy label="Loading cases…" /> : null}
      {cases?.length === 0 ? <Notice>No cases yet. Start one to begin collecting evidence.</Notice> : null}
      {cases?.map(({ id, manifest }) => {
        const pending = manifest.items.filter((i) => itemStampStatus(i) !== 'confirmed').length;
        return (
          <Card key={id} label={`Open case ${manifest.title}`} onPress={() => navigation.navigate('Case', { id })}>
            <Heading>{manifest.title}</Heading>
            <Body muted>
              {manifest.items.length} item{manifest.items.length === 1 ? '' : 's'}
              {pending ? ` · ${pending} not yet confirmed` : ''} · updated {localDate(manifest.updatedAt, manifest.timeZone)}
            </Body>
          </Card>
        );
      })}
      <Heading>More</Heading>
      <Button kind="secondary" label="Restore a case from a backup" onPress={() => navigation.navigate('Backup', {})} />
      <Button kind="secondary" label="Privacy and help" onPress={() => navigation.navigate('About')} />
    </Screen>
  );
}

export function NewCaseScreen({ navigation }: NativeStackScreenProps<RootStack, 'NewCase'>) {
  const vault = useVault();
  const [title, setTitle] = useState('');
  const [fileNumber, setFileNumber] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const id = newCaseId();
      await createCase(vault.fs, caseRoot(id), { title: title.trim() || 'My tenancy dispute', rtbFileNumber: fileNumber, disputeAccessCode: accessCode }, { key: vault.key });
      navigation.replace('Case', { id });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Title>New case</Title>
      <Field label="Name for this case" help="Only you see this. For example: Heat not fixed, 2024." value={title} onChangeText={setTitle} autoFocus />
      <Field
        label="RTB file number (optional)"
        help="From your Notice of Dispute Resolution Proceeding. Stored encrypted. You can add it later."
        value={fileNumber}
        onChangeText={setFileNumber}
        keyboardType="number-pad"
      />
      <Field
        label="Dispute access code (optional)"
        help="Stored encrypted and never put in an evidence package."
        value={accessCode}
        onChangeText={setAccessCode}
        secureTextEntry
        autoCapitalize="none"
      />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {busy ? <Busy label="Creating case…" /> : <Button label="Create case" onPress={create} />}
    </Screen>
  );
}
