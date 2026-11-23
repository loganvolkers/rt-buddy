import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Share, Text, View } from 'react-native';
import {
  type CaseSecrets,
  type CorrespondenceChannel,
  type CorrespondenceDirection,
  type LetterTemplate,
  type TenancyDetails,
  addCall,
  addMessage,
  addReminder,
  createCase,
  deemedReceivedAt,
  defaultLetters,
  defaultRules,
  emergencyCalls,
  findTemplate,
  issueTypeInfo,
  letterDate,
  loadCase,
  prefillValues,
  renderLetter,
  renderPdf,
  serviceMethods,
  suggestedCheckIn,
  suggestedTemplate,
  templatesFor,
  updateTenancy,
} from '@rt-buddy/core';
import type { RootStack } from '../App';
import { checkPastWhen, parseWhen, whenInput } from '../format';
import { caseRoot, caseSecrets, newCaseId, useCase, useCases, useVault } from '../state';
import { Body, Busy, Button, Card, Choices, Field, Glyph, Heading, Notice, Preview, Row, Screen, Title, useColors } from '../ui';

const TRAC = defaultLetters.sources.trac!;

/** Big picture tiles for the kinds of problem, from the letters file. */
export function IssueTypePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const c = useColors();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="What kind of problem is it?" style={{ gap: 8 }}>
      {defaultLetters.issueTypes.map((t) => {
        const on = t.id === value;
        return (
          <Card key={t.id} label={t.label} onPress={() => onChange(t.id)} tone={on ? 'accent' : undefined} checked={on}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <Glyph size={28}>{t.glyph}</Glyph>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: '700', color: on ? c.accent : c.fg }}>
                  {on ? '✓ ' : ''}
                  {t.label}
                </Text>
                <Body muted small>
                  {t.example}
                </Body>
              </View>
            </View>
          </Card>
        );
      })}
    </View>
  );
}

export function NewIssueScreen({ navigation }: NativeStackScreenProps<RootStack, 'NewIssue'>) {
  const vault = useVault();
  const { cases } = useCases();
  const [type, setType] = useState('repair');
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const info = issueTypeInfo(type);

  const start = async () => {
    if (!title.trim()) return setError('Give the problem a short name first, like "Bathroom sink leaking".');
    setBusy(true);
    setError(null);
    try {
      const id = newCaseId();
      // Tenancy details are the same for every problem in the same home: copy them from the latest case.
      let tenancy: TenancyDetails | undefined;
      const previous = cases?.find((x) => x.manifest.hasTenancyDetails);
      if (previous) tenancy = (await caseSecrets(vault, previous.id)).tenancy;
      await createCase(vault.fs, caseRoot(id), { title, issueType: type, issueDetail: detail, ...(tenancy ? { tenancy } : {}) }, { key: vault.key });
      navigation.replace('Case', { id });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Screen footer={busy ? <Busy label="Starting…" /> : <Button label="Start" onPress={start} />}>
      <Title subtitle="Start here, before anything else. RT Buddy helps you take photos, tell your landlord in writing, and keep every reply.">Something's wrong</Title>
      <Heading>What kind of problem is it?</Heading>
      <IssueTypePicker value={type} onChange={setType} />
      {info.emergency ? (
        <Notice tone="warning">
          If anyone is in danger, call 911 first. For an emergency repair, call your landlord's emergency contact. The law asks you to try at least {defaultRules.service?.emergencyRepairCallAttempts ?? 2} times. RT Buddy helps you keep a record of each call.
        </Notice>
      ) : null}
      <Field label="Name for this problem" help='A few words, for example "Bathroom sink leaking"' value={title} onChangeText={setTitle} />
      <Field label="What is happening? (optional)" help="Where it is and when it started. This fills in your letter." value={detail} onChangeText={setDetail} multiline />
      {error ? <Notice tone="error">{error}</Notice> : null}
    </Screen>
  );
}

// --- Tenancy details ----------------------------------------------------------

const TENANCY_FIELDS: { key: Exclude<keyof TenancyDetails, 'landlordEmailForService'>; label: string; help?: string; multiline?: boolean; keyboard?: 'phone-pad' | 'email-address' }[] = [
  { key: 'tenantName', label: 'Your name' },
  { key: 'tenantAddress', label: 'Your address', help: 'Unit number, street, city, postal code', multiline: true },
  { key: 'tenantPhone', label: 'Your phone (optional)', keyboard: 'phone-pad' },
  { key: 'landlordName', label: "Landlord's name", help: 'Or the property manager, as on your tenancy agreement' },
  { key: 'landlordAddress', label: "Landlord's address", help: 'The address for service on your tenancy agreement', multiline: true },
  { key: 'landlordPhone', label: "Landlord's phone (optional)", help: 'For text messages', keyboard: 'phone-pad' },
  { key: 'landlordEmail', label: "Landlord's email (optional)", keyboard: 'email-address' },
  { key: 'emergencyContactName', label: 'Emergency contact (optional)', help: 'The person your landlord named for emergency repairs' },
  { key: 'emergencyContactPhone', label: 'Emergency contact phone (optional)', keyboard: 'phone-pad' },
];

export function TenancyScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'Tenancy'>) {
  const { id } = route.params;
  const vault = useVault();
  const [t, setT] = useState<TenancyDetails | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void caseSecrets(vault, id).then((s) => setT(s.tenancy ?? {}));
  }, [vault, id]);

  const save = async () => {
    if (!t) return;
    setBusy(true);
    await updateTenancy(vault.fs, caseRoot(id), { key: vault.key }, t);
    navigation.goBack();
  };

  if (!t) return <Screen><Busy label="Loading…" /></Screen>;
  return (
    <Screen footer={busy ? <Busy label="Saving…" /> : <Button label="Save details" onPress={save} />}>
      <Title subtitle="Fill these in once. Every letter uses them.">Your tenancy</Title>
      <Notice>Locked on this phone. They only leave it inside a letter you choose to send.</Notice>
      {TENANCY_FIELDS.map((f) => (
        <Field
          key={f.key}
          label={f.label}
          {...(f.help ? { help: f.help } : {})}
          value={t[f.key] ?? ''}
          onChangeText={(v) => setT({ ...t, [f.key]: v })}
          {...(f.multiline ? { multiline: true } : {})}
          {...(f.keyboard ? { keyboardType: f.keyboard, autoCapitalize: 'none' as const } : {})}
        />
      ))}
      <Choices
        label="Did your landlord give this email address for serving documents?"
        options={[
          { value: 'no', label: 'No, or not sure' },
          { value: 'yes', label: 'Yes, for service' },
        ]}
        value={t.landlordEmailForService ? 'yes' : 'no'}
        onChange={(v) => setT({ ...t, landlordEmailForService: v === 'yes' })}
      />
      <Body muted small>
        Email only counts for formal notices if the landlord gave it as an address for service, for example on form RTB-51. Text messages never count as service.
      </Body>
    </Screen>
  );
}

// --- Writing to the landlord --------------------------------------------------

function TemplatePicker({ id, onPick }: { id: string; onPick: (t: LetterTemplate) => void }) {
  const { manifest } = useCase(id);
  const c = useColors();
  if (!manifest) return <Busy label="Loading…" />;
  const suggested = suggestedTemplate(manifest);
  const list = templatesFor(manifest.issue?.type);
  return (
    <>
      <Title subtitle="Pick a letter. You can change every word before sending.">Write to your landlord</Title>
      {list.map((t) => (
        <Card key={t.id} label={`Use letter: ${t.title}`} onPress={() => onPick(t)} tone={t.id === suggested?.id ? 'accent' : undefined}>
          {t.id === suggested?.id ? <Text style={{ fontSize: 13, fontWeight: '800', letterSpacing: 1, color: c.accent }}>SUGGESTED NEXT</Text> : null}
          <Body bold>{t.title}</Body>
          <Body>{t.summary}</Body>
          <Body muted small>
            {t.source.org === 'trac' ? 'TRAC template letter' : t.source.adaptedFrom ? 'RT Buddy, adapted from TRAC' : 'RT Buddy letter'}
            {t.formal ? ' · formal notice' : ''}
          </Body>
        </Card>
      ))}
      <Body muted small>
        {TRAC.attribution} {TRAC.disclaimer}
      </Body>
    </>
  );
}

type SendHow = 'email' | 'text' | 'other' | 'letter';

export function ComposeScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'Compose'>) {
  const { id, templateId } = route.params;
  const { manifest, vault, root } = useCase(id);
  const [secrets, setSecrets] = useState<CaseSecrets | null>(null);
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [version, setVersion] = useState<'letter' | 'short'>('letter');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = templateId ? findTemplate(templateId) : null;
  const methods = useMemo(() => (t?.formal ? serviceMethods(t.serviceKind ?? 'general', secrets?.tenancy) : []), [t, secrets]);
  const [method, setMethod] = useState<string>('registered-mail');
  // Formal notices count from the day they are delivered, which may be later than today.
  const [deliverWhen, setDeliverWhen] = useState(whenInput());

  // Reload when coming back from the tenancy screen, so new names fill in.
  useFocusEffect(
    useCallback(() => {
      void caseSecrets(vault, id).then(setSecrets);
    }, [vault, id]),
  );
  useEffect(() => {
    if (!t || !manifest || !secrets) return;
    const fresh = prefillValues(t, { manifest, tenancy: secrets.tenancy, rtbFileNumber: secrets.rtbFileNumber });
    // Keep what the person typed; refresh only the common details (names, addresses).
    setValues((old) => (old ? { ...old, tenantName: fresh.tenantName!, tenantAddress: fresh.tenantAddress!, landlordName: fresh.landlordName!, landlordAddress: fresh.landlordAddress! } : fresh));
  }, [t?.id, manifest, secrets]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!t) return <Screen><TemplatePicker id={id} onPick={(x) => navigation.setParams({ templateId: x.id })} /></Screen>;
  if (!manifest || !secrets || !values) return <Screen><Busy label="Loading…" /></Screen>;

  const tenancy = secrets.tenancy ?? {};
  const chosen = methods.find((m) => m.id === method && m.allowed);
  const deliverAt = parseWhen(deliverWhen);
  const rendered = renderLetter(t, {
    ...values,
    serviceMethod: t.formal && chosen ? chosen.phrase : '',
    deliveredOn: t.formal && deliverAt ? letterDate(deliverAt, manifest.timeZone) : '',
  });
  const text = version === 'short' && rendered.short ? rendered.short : rendered.letter;
  const needsDetails = !tenancy.tenantName || !tenancy.landlordName;

  const send = async (how: SendHow) => {
    if (rendered.missing.length) return setError(`Fill in: ${rendered.missing.join(', ')}.`);
    if (t.formal && !deliverAt) return setError('Write the delivery date like 2026-11-14 15:05.');
    if (t.formal && !chosen) return setError('Choose how you will deliver it.');
    setError(null);
    setBusy('Saving a signed copy…');
    try {
      const channel: CorrespondenceChannel = how === 'other' ? 'other' : how;
      await addMessage(
        vault.fs,
        root,
        {
          direction: 'to-landlord',
          channel,
          text,
          subject: rendered.subject,
          templateId: t.id,
          status: 'draft-sent',
          ...(t.formal && deliverAt ? { at: deliverAt } : {}),
          ...(t.formal && (how === 'letter' || (how === 'email' && method === 'email-for-service')) ? { serviceMethod: how === 'email' ? 'email-for-service' : method } : {}),
        },
        secrets,
      );
      const after = await loadCase(vault.fs, root);
      const due = t.stage && t.stage !== 'resolved' ? suggestedCheckIn(after) : null;
      if (due) await addReminder(vault.fs, root, { due, label: `Check in: has your landlord replied about “${after.title}”?` });
      setBusy('Opening…');
      const enc = encodeURIComponent;
      try {
        if (how === 'email') await Linking.openURL(`mailto:${enc(tenancy.landlordEmail ?? '')}?subject=${enc(rendered.subject)}&body=${enc(text)}`);
        else if (how === 'text') await Linking.openURL(`smsto:${enc(tenancy.landlordPhone ?? '')}?body=${enc(text)}`);
        else if (how === 'letter') {
          const pdf = await renderPdf({ title: t.title, blocks: text.split('\n\n').map((p) => ({ type: 'p' as const, text: p })) });
          for (const name of await vault.exports.list('/')) await vault.exports.remove(`/${name}`);
          const path = `/${t.title.replace(/[^A-Za-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.pdf`;
          await vault.exports.writeFile(path, pdf);
          await Sharing.shareAsync(vault.exports.uri(path), { mimeType: 'application/pdf', dialogTitle: 'Print or save the letter' });
        } else await Share.share({ message: text, title: rendered.subject });
      } catch {
        // No email or SMS app answered: offer the share sheet instead.
        await Share.share({ message: text, title: rendered.subject });
      }
      navigation.goBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };

  return (
    <Screen>
      <Title subtitle={t.summary}>{t.title}</Title>
      {t.source.org === 'trac' ? (
        <Notice action={{ label: "TRAC's template letters", onPress: () => void Linking.openURL(TRAC.url!) }}>
          Wording from TRAC's template letter “{t.source.title}”. {TRAC.disclaimer}
        </Notice>
      ) : t.source.adaptedFrom ? (
        <Notice>RT Buddy wording, adapted from TRAC's letter “{t.source.adaptedFrom.title}”. Not reviewed by TRAC.</Notice>
      ) : null}

      {needsDetails ? (
        <Notice tone="warning" action={{ label: 'Add your tenancy details', onPress: () => navigation.navigate('Tenancy', { id }) }}>
          Add your name and your landlord's details once, and every letter fills them in.
        </Notice>
      ) : (
        <Row glyph="🏠" title="Your tenancy details" subtitle={`${tenancy.tenantName} · to ${tenancy.landlordName}`} onPress={() => navigation.navigate('Tenancy', { id })} />
      )}

      <Heading>Fill in</Heading>
      {t.fields.map((f) => (
        <Field
          key={f.key}
          label={f.label}
          {...(f.help ? { help: f.help } : {})}
          value={values[f.key] ?? ''}
          onChangeText={(v) => setValues({ ...values, [f.key]: v })}
          {...(f.multiline ? { multiline: true } : {})}
          {...(f.type === 'number' ? { keyboardType: 'number-pad' as const } : {})}
        />
      ))}

      {t.formal ? (
        <>
          <Heading glyph="📮">How you will deliver it</Heading>
          <Notice tone="warning">This is a formal notice. Deliver it in a way the Residential Tenancy Act allows and keep proof. A text message does not count.</Notice>
          <Choices label="Delivery" options={methods.filter((m) => m.allowed).map((m) => ({ value: m.id, label: m.label }))} value={method} onChange={setMethod} />
          {methods
            .filter((m) => !m.allowed && m.reason && m.id === 'email-for-service')
            .map((m) => (
              <Body key={m.id} muted small>
                Email: {m.reason}
              </Body>
            ))}
          <Field label="When will you deliver it?" help="Year-month-day and time, for example 2026-11-14 15:05" value={deliverWhen} onChangeText={setDeliverWhen} />
          {chosen && deliverAt ? (
            <Body muted small>
              Counts as received {chosen.deemedReceivedDays === 0 ? `on ${letterDate(deliverAt, manifest.timeZone)}` : `on ${letterDate(deemedReceivedAt(chosen.id, deliverAt)!, manifest.timeZone)}`}, unless it arrives sooner.
            </Body>
          ) : null}
        </>
      ) : null}

      {rendered.short && !t.formal ? (
        <Choices
          label="Version"
          options={[
            { value: 'letter', label: 'Full letter' },
            { value: 'short', label: 'Short text message' },
          ]}
          value={version}
          onChange={setVersion}
        />
      ) : null}

      <Heading>Preview</Heading>
      {rendered.missing.length ? <Notice tone="warning">Still to fill in: {rendered.missing.join(', ')}.</Notice> : null}
      <Preview label="Letter preview">{text}</Preview>

      <Heading>Send it</Heading>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {busy ? (
        <Busy label={busy} />
      ) : t.formal ? (
        <>
          <Button label="Print or deliver it myself" glyph="🖨️" onPress={() => void send('letter')} />
          {method === 'email-for-service' ? <Button kind="secondary" glyph="✉️" label="Send by email" onPress={() => void send('email')} /> : null}
        </>
      ) : (
        <>
          <Button label="Send by email" onPress={() => void send('email')} />
          <Button kind="secondary" glyph="💬" label="Send as a text message" onPress={() => void send('text')} />
          <Button kind="secondary" glyph="📤" label="Share to another app" hint="WhatsApp, Messenger and others" onPress={() => void send('other')} />
          <Button kind="quiet" glyph="🖨️" label="Print or deliver it myself" onPress={() => void send('letter')} />
        </>
      )}
      <Body muted small>
        RT Buddy keeps a signed, timestamped copy of exactly this text. Your own email or messaging app sends it; RT Buddy never sends anything itself.
      </Body>
    </Screen>
  );
}

// --- Logging messages and calls ------------------------------------------------

const DIRECTIONS: { value: CorrespondenceDirection; label: string; glyph: string }[] = [
  { value: 'from-landlord', label: 'From my landlord', glyph: '📥' },
  { value: 'to-landlord', label: 'Me to my landlord', glyph: '📤' },
  { value: 'other', label: 'Someone else', glyph: '👥' },
];

const CHANNELS: { value: CorrespondenceChannel; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'email', label: 'Email' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'in-person', label: 'In person' },
  { value: 'letter', label: 'Letter' },
  { value: 'other', label: 'Other' },
];

export function LogMessageScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'LogMessage'>) {
  const { id } = route.params;
  const vault = useVault();
  const [direction, setDirection] = useState<CorrespondenceDirection>('from-landlord');
  const [channel, setChannel] = useState<CorrespondenceChannel>('text');
  const [when, setWhen] = useState(whenInput());
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!text.trim()) return setError('Type or paste the message first.');
    const checked = checkPastWhen(when);
    if ('error' in checked) return setError(checked.error);
    const at = checked.at;
    setBusy(true);
    try {
      const item = await addMessage(vault.fs, caseRoot(id), { direction, channel, at, text }, await caseSecrets(vault, id));
      navigation.replace('Item', { id, itemId: item.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Screen footer={busy ? <Busy label="Saving and signing…" /> : <Button label="Save message" onPress={save} />}>
      <Title subtitle="Paste or type a message, word for word. Tip: in most apps you can also share a message or a screenshot straight to RT Buddy.">Log a message</Title>
      <Choices label="Who was it from?" options={DIRECTIONS} value={direction} onChange={setDirection} />
      <Choices label="How was it sent?" options={CHANNELS} value={channel} onChange={setChannel} />
      <Field label="When was it sent?" help="Year-month-day and time, for example 2026-11-14 15:05" value={when} onChangeText={setWhen} />
      <Field label="Message" value={text} onChangeText={setText} multiline placeholder="Paste the message here" />
      {error ? <Notice tone="error">{error}</Notice> : null}
    </Screen>
  );
}

export function LogCallScreen({ route, navigation }: NativeStackScreenProps<RootStack, 'LogCall'>) {
  const { id, emergency } = route.params;
  const { manifest, vault, root } = useCase(id);
  const [direction, setDirection] = useState<'to-landlord' | 'from-landlord'>('to-landlord');
  const [answered, setAnswered] = useState<'yes' | 'no'>(emergency ? 'no' : 'yes');
  const [isEmergency, setIsEmergency] = useState<'yes' | 'no'>(emergency ? 'yes' : 'no');
  const [when, setWhen] = useState(whenInput());
  const [minutes, setMinutes] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const already = manifest ? emergencyCalls(manifest).length : 0;
  const needed = defaultRules.service?.emergencyRepairCallAttempts ?? 2;

  const save = async () => {
    const checked = checkPastWhen(when);
    if ('error' in checked) return setError(checked.error);
    const at = checked.at;
    setBusy(true);
    try {
      const em = isEmergency === 'yes' && direction === 'to-landlord';
      const item = await addCall(
        vault.fs,
        root,
        { direction, answered: answered === 'yes', at, ...(Number(minutes) > 0 ? { minutes: Number(minutes) } : {}), ...(notes.trim() ? { notes } : {}), ...(em ? { emergencyContact: true } : {}) },
        await caseSecrets(vault, id),
      );
      navigation.replace('Item', { id, itemId: item.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Screen footer={busy ? <Busy label="Saving and signing…" /> : <Button label="Save call" onPress={save} />}>
      <Title subtitle="Write it down right after the call, while you remember.">Log a phone call</Title>
      {emergency ? (
        <Notice tone="warning">
          For an emergency repair, the Residential Tenancy Act asks you to phone the emergency contact at least {needed} times before arranging the repair yourself. Logged so far: {already} of {needed}.
        </Notice>
      ) : null}
      <Choices
        label="Who called?"
        options={[
          { value: 'to-landlord', label: 'I called', glyph: '📤' },
          { value: 'from-landlord', label: 'They called me', glyph: '📥' },
        ]}
        value={direction}
        onChange={setDirection}
      />
      <Choices
        label="Did anyone answer?"
        options={[
          { value: 'yes', label: 'Answered' },
          { value: 'no', label: 'No answer' },
        ]}
        value={answered}
        onChange={setAnswered}
      />
      {direction === 'to-landlord' ? (
        <Choices
          label="Was it the emergency contact number?"
          options={[
            { value: 'no', label: 'No' },
            { value: 'yes', label: 'Yes, the emergency contact' },
          ]}
          value={isEmergency}
          onChange={setIsEmergency}
        />
      ) : null}
      <Field label="When was the call?" help="Year-month-day and time, for example 2026-11-14 15:05" value={when} onChangeText={setWhen} />
      <Field label="How many minutes? (optional)" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" />
      <Field label="What was said? (optional)" help="Who said what, and anything agreed" value={notes} onChangeText={setNotes} multiline />
      {error ? <Notice tone="error">{error}</Notice> : null}
    </Screen>
  );
}
