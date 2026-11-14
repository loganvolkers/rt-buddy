import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { STAGE_LABEL, createCase, dueReminders } from '@rt-buddy/core';
import type { RootStack } from '../App';
import { itemReady, plural, relativeDay } from '../format';
import { caseRoot, newCaseId, useCases, useVault } from '../state';
import { Body, Busy, Button, Card, Field, Glyph, Heading, Meter, Notice, Row, Screen, Title, useColors } from '../ui';

function Hero() {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 8, marginBottom: 4 }}>
      <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Glyph size={30}>🏠</Glyph>
      </View>
      <View style={{ flex: 1 }}>
        <Text accessibilityRole="header" style={{ fontSize: 26, lineHeight: 32, fontWeight: '800', color: c.fg }}>
          RT Buddy
        </Text>
        <Text style={{ fontSize: 16, lineHeight: 22, color: c.muted }}>Your evidence for the tenancy branch</Text>
      </View>
    </View>
  );
}

/** Three pictures that explain the whole app without much reading. */
function HowItWorks() {
  const c = useColors();
  const steps = [
    { glyph: '📸', word: 'Collect' },
    { glyph: '🔒', word: 'Prove' },
    { glyph: '📦', word: 'Share' },
  ];
  return (
    <View accessibilityLabel="How it works: collect evidence, prove when it was made, share it with the RTB." accessible style={{ flexDirection: 'row', alignItems: 'center', marginVertical: 8 }}>
      {steps.map((s, i) => (
        <View key={s.word} style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, alignItems: 'center', gap: 4 }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
              <Glyph size={26}>{s.glyph}</Glyph>
            </View>
            <Text style={{ fontSize: 15, fontWeight: '700', color: c.fg }}>
              {i + 1}. {s.word}
            </Text>
          </View>
          {i < steps.length - 1 ? <Text style={{ fontSize: 20, color: c.accent, marginBottom: 24 }}>›</Text> : null}
        </View>
      ))}
    </View>
  );
}

export function CasesScreen({ navigation }: NativeStackScreenProps<RootStack, 'Cases'>) {
  const { cases, reload } = useCases();
  const c = useColors();
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  return (
    <Screen edges={['top', 'bottom', 'left', 'right']}>
      <Hero />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.okSoft, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 }}>
        <Glyph size={16}>🔒</Glyph>
        <Text style={{ flex: 1, fontSize: 15, lineHeight: 20, color: c.ok, fontWeight: '600' }}>Everything stays on this phone.</Text>
      </View>

      <Card tone="accent">
        <Heading glyph="🛠️">Problem with your rental?</Heading>
        <Body>Start here, at the first sign of trouble. Take photos, tell your landlord in writing with a TRAC template letter, and keep every reply.</Body>
        <Button label="Something's wrong" hint="Start a new problem with your landlord" onPress={() => navigation.navigate('NewIssue')} />
      </Card>

      <Heading>Your cases</Heading>
      {cases === null ? <Busy label="Loading cases…" /> : null}

      {cases?.length === 0 ? (
        <Card>
          <Heading glyph="📂">No cases yet</Heading>
          <Body>A case holds the evidence for one problem, like a broken heater or a lost deposit.</Body>
          <HowItWorks />
          <Button kind="secondary" label="Start a new case" hint="If you already have an RTB dispute" onPress={() => navigation.navigate('NewCase')} />
        </Card>
      ) : null}

      {cases && cases.length > 0 ? (
        <>
          {cases.map(({ id, manifest }) => {
            const total = manifest.items.length;
            const ready = manifest.items.filter(itemReady).length;
            const due = dueReminders(manifest).length;
            return (
              <Card key={id} label={`Open case ${manifest.title}`} onPress={() => navigation.navigate('Case', { id })}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                    <Glyph size={22}>📁</Glyph>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 19, lineHeight: 24, fontWeight: '700', color: c.fg }}>{manifest.title}</Text>
                    <Body muted small>
                      {manifest.issue ? `${STAGE_LABEL[manifest.issue.stage]} · ` : ''}
                      {plural(total, 'item')} · updated {relativeDay(manifest.updatedAt, manifest.timeZone)}
                    </Body>
                    {due ? <Body bold>⏰ Check in with your landlord today</Body> : null}
                  </View>
                  <Text aria-hidden style={{ fontSize: 26, color: c.muted }}>
                    ›
                  </Text>
                </View>
                {total > 0 ? (
                  <View style={{ marginTop: 8 }}>
                    <Meter parts={[{ value: ready, color: c.ok }, { value: total - ready, color: 'transparent' }]} />
                    <Body muted small>
                      {ready === total ? '🎉 All ready for the RTB' : `${ready} of ${total} ready for the RTB`}
                    </Body>
                  </View>
                ) : null}
              </Card>
            );
          })}
          <Button kind="secondary" label="Start a new case" onPress={() => navigation.navigate('NewCase')} />
        </>
      ) : null}

      <Heading>More</Heading>
      <Row glyph="♻️" title="Restore a case from a backup" onPress={() => navigation.navigate('Backup', {})} />
      <Row glyph="🛟" title="Privacy and help" onPress={() => navigation.navigate('About')} />
      <Body muted small>
        RT Buddy helps you organise evidence for the BC Residential Tenancy Branch. It is not legal advice.
      </Body>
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
      <Title subtitle="Give it a short name. You can change the rest later.">New case</Title>
      <Field label="Name for this case" help="Only you see this." placeholder="Heat not fixed" value={title} onChangeText={setTitle} autoFocus />

      <Card>
        <Heading glyph="📨">Have your RTB papers?</Heading>
        <Body muted small>
          These are on your Notice of Dispute Resolution Proceeding. Skip them if you don't have them yet. Both are kept locked on this phone.
        </Body>
        <View style={{ height: 8 }} />
        <Field label="RTB file number (optional)" help="Printed on your evidence summary." value={fileNumber} onChangeText={setFileNumber} keyboardType="number-pad" placeholder="910001234" />
        <Field
          label="Dispute access code (optional)"
          help="Never put in an evidence package."
          value={accessCode}
          onChangeText={setAccessCode}
          secureTextEntry
          autoCapitalize="none"
        />
      </Card>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {busy ? <Busy label="Creating case…" /> : <Button label="Create case" onPress={create} />}
    </Screen>
  );
}
