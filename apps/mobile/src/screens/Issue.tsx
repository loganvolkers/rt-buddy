import * as ImagePicker from 'expo-image-picker';
import { Linking, Text, View } from 'react-native';
import {
  type CaseManifest,
  type EvidenceItem,
  CHANNEL_LABEL,
  STAGE_LABEL,
  completeReminder,
  correspondenceLog,
  daysSinceFirstReport,
  defaultRules,
  dueReminders,
  emergencyCalls,
  issueTypeInfo,
  markCorrespondence,
  openReminders,
  setStage,
  suggestedTemplate,
} from '@rt-buddy/core';
import { friendlyDay, plural } from '../format';
import { caseRoot, importFile } from '../state';
import type { Vault } from '../vault';
import { Body, Button, Card, Chip, Glyph, Notice, useColors } from '../ui';

export interface IssueActions {
  compose: (templateId?: string) => void;
  logMessage: () => void;
  logCall: (emergency?: boolean) => void;
  exportPackage: () => void;
  rtbDetails: () => void;
  /** Run a change, then reload the case. */
  run: (label: string, fn: () => Promise<string | void>) => void;
  busy: boolean;
}

const RENT_WARNING =
  'Keep paying your full rent. Holding back rent for repairs without an RTB order, or without following the emergency repair rules exactly, can lead to eviction.';

function tracLine(): string {
  const trac = defaultRules.contacts?.trac;
  return trac ? `Not sure? Call the ${trac.name} at ${trac.phones[0]}.` : '';
}

/** The latest message sent from RT Buddy that the tenant has not yet confirmed went out. */
function unconfirmedSend(m: CaseManifest): EvidenceItem | undefined {
  const log = correspondenceLog(m);
  const proven = new Set(log.map((i) => i.correspondence!.proofOf).filter(Boolean));
  return [...log].reverse().find((i) => i.correspondence!.status === 'draft-sent' && !proven.has(i.id));
}

/** Top-of-case card for a problem: where it is, and the one thing to do next. */
export function IssueCard({ manifest, vault, id, actions }: { manifest: CaseManifest; vault: Vault; id: string; actions: IssueActions }) {
  const c = useColors();
  const issue = manifest.issue!;
  const info = issueTypeInfo(issue.type);
  const days = daysSinceFirstReport(manifest);
  const due = dueReminders(manifest);
  const next = openReminders(manifest).find((r) => !due.includes(r));
  const pending = unconfirmedSend(manifest);
  const suggested = suggestedTemplate(manifest);
  const calls = emergencyCalls(manifest).length;
  const needed = defaultRules.service?.emergencyRepairCallAttempts ?? 2;
  const svc = defaultRules.service;
  const go = (stage: Parameters<typeof setStage>[2]) => actions.run('Saving…', async () => void (await setStage(vault.fs, caseRoot(id), stage)));

  const confirmSent = (item: EvidenceItem) =>
    actions.run('Saving…', async () => {
      await markCorrespondence(vault.fs, caseRoot(id), item.id, { ...item.correspondence!, status: 'sent' });
      return 'Marked as sent.';
    });
  const addProof = (item: EvidenceItem) =>
    actions.run('Adding proof…', async () => {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: false, quality: 1, exif: false });
      if (res.canceled || !res.assets[0]) return;
      const a = res.assets[0];
      await importFile(
        vault,
        id,
        { uri: a.uri, name: a.fileName ?? `proof-${Date.now()}.png`, mimeType: a.mimeType ?? null },
        {
          kind: 'screenshot',
          title: `Proof sent: ${item.title}`,
          description: `Screenshot showing my ${CHANNEL_LABEL[item.correspondence!.channel].toLowerCase()} of ${friendlyDay(item.correspondence!.at, manifest.timeZone)} was sent.`,
          significance: 'Shows the message was sent to the landlord.',
          correspondence: { ...item.correspondence!, status: 'sent', proofOf: item.id, at: new Date().toISOString() },
        },
      );
      await markCorrespondence(vault.fs, caseRoot(id), item.id, { ...item.correspondence!, status: 'sent' });
      return 'Proof added.';
    });

  const step = (() => {
    switch (issue.stage) {
      case 'capture':
        return {
          title: info.emergency ? 'Call the emergency contact, then send a message' : 'Tell your landlord in writing',
          body: info.emergency
            ? `Phone the emergency contact your landlord gave you. Try at least ${needed} times, and log each call. Then send a short message.`
            : 'Take photos first if you can. Then send a written request. RT Buddy fills in a TRAC template letter for you.',
          buttons: (
            <>
              {info.emergency ? <Button label="Log a call to the emergency contact" onPress={() => actions.logCall(true)} disabled={actions.busy} /> : null}
              <Button kind={info.emergency ? 'secondary' : 'primary'} label="Tell your landlord" onPress={() => actions.compose(suggested?.id)} disabled={actions.busy} />
            </>
          ),
        };
      case 'reported':
      case 'following-up':
        return {
          title: 'Waiting for your landlord',
          body: 'When they reply, log it here, or share their message to RT Buddy. If nothing happens in a reasonable time, send a follow-up.',
          buttons: (
            <>
              <Button label="Log their reply" onPress={actions.logMessage} disabled={actions.busy} />
              {suggested ? <Button kind="secondary" label={issue.stage === 'reported' ? 'Send a follow-up' : 'Send a final notice'} onPress={() => actions.compose(suggested.id)} disabled={actions.busy} /> : null}
            </>
          ),
        };
      case 'final-notice':
        return {
          title: 'If it is still not fixed, you can apply to the RTB',
          body: `After the date in your notice, you can apply for dispute resolution online. The fee is $100 and can be waived. ${RENT_WARNING} ${tracLine()}`,
          buttons: (
            <>
              <Button kind="secondary" glyph="↗" label="How to apply (RTB website)" onPress={() => void Linking.openURL(defaultRules.links.rtbApply ?? defaultRules.links.rtbHome!)} />
              <Button label="I have applied to the RTB" onPress={() => go('applied')} disabled={actions.busy} />
            </>
          ),
        };
      case 'applied':
        return {
          title: 'Serve the Notice of Dispute Resolution Proceeding',
          body: `Give your landlord the RTB's package within ${svc?.noticeOfProceedingServeWithinDays ?? 3} days of receiving it (${svc?.expeditedServeWithinDays ?? 1} day for an expedited hearing), by hand, registered mail, or email for service. Then send the RTB proof of service (form RTB-55).`,
          buttons: (
            <>
              <Button label="Write the cover letter" onPress={() => actions.compose('rtb-notice-of-proceeding-cover')} disabled={actions.busy} />
              <Button kind="secondary" label="Add the RTB file number" onPress={actions.rtbDetails} />
              <Button kind="quiet" label="I have served it" onPress={() => go('served')} disabled={actions.busy} />
            </>
          ),
        };
      case 'served':
      case 'evidence':
      case 'hearing':
        return {
          title: 'Get your evidence in on time',
          body: `Your evidence must reach the RTB and your landlord at least ${svc?.evidenceReceivedDaysBeforeHearing.applicant ?? 14} days before the hearing. Your correspondence log goes in the package.`,
          buttons: <Button label="Make the evidence package" onPress={actions.exportPackage} disabled={actions.busy} />,
        };
      case 'resolved':
        return {
          title: 'Resolved',
          body: 'This problem is marked as fixed. Everything stays here in case it comes back.',
          buttons: <Button kind="secondary" label="It came back: reopen" onPress={() => go('reported')} disabled={actions.busy} />,
        };
    }
  })();

  return (
    <Card tone={issue.stage === 'resolved' ? 'ok' : 'accent'}>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
        <Glyph size={28}>{issue.stage === 'resolved' ? '✅' : info.glyph}</Glyph>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 13, fontWeight: '800', letterSpacing: 1, color: issue.stage === 'resolved' ? c.ok : c.accent }}>{STAGE_LABEL[issue.stage].toUpperCase()}</Text>
          <Body bold>{step.title}</Body>
          <Body>{step.body}</Body>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Chip>{info.label}</Chip>
            {days !== null && issue.stage !== 'resolved' ? <Chip>{days === 0 ? 'Landlord told today' : `${plural(days, 'day')} since you told your landlord`}</Chip> : null}
            {info.emergency && issue.stage !== 'resolved' ? <Chip tone={calls >= needed ? 'ok' : 'warning'}>{`📞 ${calls} of ${needed} emergency calls logged`}</Chip> : null}
          </View>
        </View>
      </View>

      {pending ? (
        <Notice
          action={{ label: 'Yes, it was sent', onPress: () => confirmSent(pending) }}
        >
          {`Did your ${CHANNEL_LABEL[pending.correspondence!.channel].toLowerCase()} “${pending.title}” go out? A screenshot of the sent message is good proof.`}
        </Notice>
      ) : null}
      {pending ? <Button kind="quiet" glyph="🖼️" label="Add a screenshot as proof" onPress={() => addProof(pending)} disabled={actions.busy} /> : null}

      {due.map((r) => (
        <Notice key={r.id} tone="warning" action={{ label: 'Done', onPress: () => actions.run('Saving…', async () => void (await completeReminder(vault.fs, caseRoot(id), r.id))) }}>
          {`⏰ ${r.label}`}
        </Notice>
      ))}
      {next && !due.length ? (
        <Body muted small>
          Next check-in: {friendlyDay(next.due, manifest.timeZone)}. A reminder, not a legal deadline.
        </Body>
      ) : null}

      <View style={{ gap: 8, marginTop: 8 }}>{step.buttons}</View>
      {issue.stage !== 'resolved' ? <Button kind="quiet" label="It has been fixed" onPress={() => actions.compose('rtb-resolved')} disabled={actions.busy} /> : null}
      {issue.stage !== 'resolved' && issue.stage !== 'capture' ? <Button kind="quiet" label="Mark as resolved" onPress={() => go('resolved')} disabled={actions.busy} /> : null}
    </Card>
  );
}
