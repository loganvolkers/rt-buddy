import { addNote, loadCase, newIssue, saveCase, updateEvidence } from './case';
import type { Doc } from './docs';
import type { FileSystemPort } from './fs';
import { randomBytes } from './bytes';
import { type LetterSet, defaultLetters, findTemplate, letterDate, letterTime } from './letters';
import type {
  CaseManifest,
  CaseSecrets,
  Correspondence,
  CorrespondenceChannel,
  CorrespondenceDirection,
  CorrespondenceStatus,
  EvidenceItem,
  IssueStage,
  Reminder,
  TenancyDetails,
} from './model';
import { localDate } from './naming';
import { defaultRules, type RtbRules, type ServiceRules } from './rules';

/**
 * The correspondence log: messages, calls and letters between the tenant and
 * the landlord, from the first report of a problem. Each one is an evidence
 * item like any other (hashed, signed, timestamped) with a `correspondence`
 * field, so it can go straight into an RTB evidence package.
 */

export const STAGES: IssueStage[] = ['capture', 'reported', 'following-up', 'final-notice', 'applied', 'served', 'evidence', 'hearing', 'resolved'];

export const STAGE_LABEL: Record<IssueStage, string> = {
  capture: 'Getting the evidence together',
  reported: 'Told the landlord in writing',
  'following-up': 'Followed up',
  'final-notice': 'Final notice given',
  applied: 'Applied to the RTB',
  served: 'Notice of hearing served',
  evidence: 'Evidence served',
  hearing: 'Hearing',
  resolved: 'Resolved',
};

export const CHANNEL_LABEL: Record<CorrespondenceChannel, string> = {
  email: 'Email',
  text: 'Text message',
  whatsapp: 'WhatsApp',
  call: 'Phone call',
  'in-person': 'In person',
  letter: 'Letter',
  portal: 'Landlord portal',
  other: 'Message',
};

export const DIRECTION_LABEL: Record<CorrespondenceDirection, string> = {
  'to-landlord': 'To landlord',
  'from-landlord': 'From landlord',
  other: 'Other',
};

const nowIso = () => new Date().toISOString();

function reminderId(): string {
  return `rm-${Array.from(randomBytes(5), (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

// --- Stages and reminders ----------------------------------------------------

/** Start tracking a problem on an existing case (one made before issues existed, or for a dispute). */
export async function startIssue(fs: FileSystemPort, root: string, type: string, detail?: string): Promise<CaseManifest> {
  const m = await loadCase(fs, root);
  if (!m.issue) m.issue = newIssue(type, nowIso(), detail);
  else {
    m.issue.type = type;
    if (detail?.trim()) m.issue.detail = detail.trim();
  }
  await saveCase(fs, root, m);
  return m;
}

function applyStage(m: CaseManifest, stage: IssueStage, at: string) {
  if (!m.issue) m.issue = newIssue('other', at);
  if (m.issue.stage === stage) return;
  m.issue.stage = stage;
  m.issue.stageHistory.push({ stage, at });
  if (stage === 'resolved') for (const r of m.issue.reminders) r.done = true;
}

/** Move the issue to a stage (forwards or back). Resolving it clears open reminders. */
export async function setStage(fs: FileSystemPort, root: string, stage: IssueStage, at: Date | string = new Date()): Promise<CaseManifest> {
  const m = await loadCase(fs, root);
  applyStage(m, stage, new Date(at).toISOString());
  await saveCase(fs, root, m);
  return m;
}

/** Only ever move forwards automatically; the tenant can still go back by hand. */
function advanceStage(m: CaseManifest, stage: IssueStage | null | undefined, at: string) {
  if (!stage || !m.issue) return;
  if (m.issue.stage === 'resolved' && stage !== 'resolved') return;
  if (STAGES.indexOf(stage) > STAGES.indexOf(m.issue.stage)) applyStage(m, stage, at);
}

export async function addReminder(fs: FileSystemPort, root: string, reminder: { due: Date | string; label: string }): Promise<Reminder> {
  const m = await loadCase(fs, root);
  if (!m.issue) m.issue = newIssue('other');
  const r: Reminder = { id: reminderId(), due: new Date(reminder.due).toISOString(), label: reminder.label.trim() };
  m.issue.reminders.push(r);
  await saveCase(fs, root, m);
  return r;
}

export async function completeReminder(fs: FileSystemPort, root: string, id: string): Promise<void> {
  const m = await loadCase(fs, root);
  const r = m.issue?.reminders.find((x) => x.id === id);
  if (!r) throw new Error(`No reminder ${id}`);
  r.done = true;
  await saveCase(fs, root, m);
}

export function openReminders(m: CaseManifest): Reminder[] {
  return (m.issue?.reminders ?? []).filter((r) => !r.done).sort((a, b) => a.due.localeCompare(b.due));
}

/** Reminders due today or earlier (in the case's time zone). */
export function dueReminders(m: CaseManifest, now: Date = new Date()): Reminder[] {
  const today = localDate(now.toISOString(), m.timeZone);
  return openReminders(m).filter((r) => localDate(r.due, m.timeZone) <= today);
}

/** RT Buddy's suggested check-in after a letter: a prompt, not a legal deadline. */
export function suggestedCheckIn(m: CaseManifest, from: Date = new Date(), letters: LetterSet = defaultLetters): Date | null {
  const info = letters.issueTypes.find((t) => t.id === m.issue?.type);
  const days = info?.checkInDays;
  if (days === null || days === undefined) return null;
  return new Date(from.getTime() + Math.max(days, 0) * 86_400_000 + (days === 0 ? 4 * 3_600_000 : 0));
}

// --- Service ----------------------------------------------------------------

export interface ServiceMethodOption {
  id: string;
  label: string;
  /** For the letter: "I am giving you this letter by <phrase>". */
  phrase: string;
  deemedReceivedDays: number;
  /** False when this record cannot be served this way, or the landlord gave no address for service. */
  allowed: boolean;
  reason?: string;
}

function serviceRules(rules: RtbRules): ServiceRules {
  if (!rules.service?.methods) throw new Error(`Rules ${rules.version} have no service methods`);
  return rules.service;
}

/** Ways to deliver a formal notice, with the ones that do not apply marked and explained. */
export function serviceMethods(kind: 'general' | 'disputeApplication', tenancy: TenancyDetails | undefined, rules: RtbRules = defaultRules): ServiceMethodOption[] {
  return Object.entries(serviceRules(rules).methods).map(([id, m]) => {
    let allowed = kind === 'general' ? m.general : m.disputeApplication;
    let reason: string | undefined = allowed ? undefined : 'Not allowed for the dispute resolution package. Use registered mail, hand it over, or email for service.';
    if (allowed && id === 'email-for-service' && !tenancy?.landlordEmailForService) {
      allowed = false;
      reason = 'Only if the landlord gave this email address for service, for example on form RTB-51.';
    }
    if (allowed && id === 'fax-for-service') {
      allowed = false;
      reason = 'Only if the landlord gave a fax number for service.';
    }
    return { id, label: m.label, phrase: m.phrase, deemedReceivedDays: m.deemedReceivedDays, allowed, ...(reason ? { reason } : {}) };
  });
}

/** When a record served this way is deemed received (RTA s. 90, Regulation s. 44), unless it arrived earlier. */
export function deemedReceivedAt(methodId: string, servedAt: Date | string, rules: RtbRules = defaultRules): string | undefined {
  const m = serviceRules(rules).methods[methodId];
  if (!m) return undefined;
  return new Date(new Date(servedAt).getTime() + m.deemedReceivedDays * 86_400_000).toISOString();
}

export function serviceMethodPhrase(methodId: string | undefined, rules: RtbRules = defaultRules): string {
  if (!methodId) return '';
  return serviceRules(rules).methods[methodId]?.phrase ?? methodId;
}

export function serviceMethodLabel(methodId: string | undefined, rules: RtbRules = defaultRules): string {
  if (!methodId) return '';
  return serviceRules(rules).methods[methodId]?.label ?? methodId;
}

// --- Adding messages and calls -----------------------------------------------

export interface MessageInput {
  direction: CorrespondenceDirection;
  channel: CorrespondenceChannel;
  counterpart?: string;
  at?: Date | string;
  text: string;
  subject?: string;
  title?: string;
  status?: CorrespondenceStatus;
  /** The template it came from; its stage moves the issue along. */
  templateId?: string;
  serviceMethod?: string;
  inReplyTo?: string;
  significance?: string;
}

function lowerFirst(s: string) {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

export function messageTitle(direction: CorrespondenceDirection, channel: CorrespondenceChannel, counterpart: string): string {
  const what = CHANNEL_LABEL[channel];
  const who = lowerFirst(counterpart);
  if (direction === 'to-landlord') return `${what} to ${who}`;
  if (direction === 'from-landlord') return `${what} from ${who}`;
  return what;
}

/** A suggested "why it matters", which the tenant can change. */
export function suggestedSignificance(c: Pick<Correspondence, 'direction' | 'channel' | 'at' | 'emergencyContact' | 'status'>, timeZone: string): string {
  const day = letterDate(c.at, timeZone);
  if (c.emergencyContact) return `Shows I phoned the landlord's emergency contact on ${day}, before arranging an emergency repair (Residential Tenancy Act s. 33).`;
  if (c.channel === 'call') return `Record of my phone call with the landlord on ${day}.`;
  if (c.direction === 'to-landlord') return `Shows I told the landlord about this in writing on ${day}.`;
  if (c.direction === 'from-landlord') return `The landlord's reply on ${day}.`;
  return `Correspondence about this problem on ${day}.`;
}

function messageFileText(input: MessageInput, c: Correspondence, timeZone: string, rules: RtbRules): string {
  const lines = [
    messageTitle(c.direction, c.channel, c.counterpart),
    `Date: ${letterDate(c.at, timeZone)}, ${letterTime(c.at, timeZone)} (${timeZone})`,
  ];
  if (input.subject?.trim()) lines.push(`Subject: ${input.subject.trim()}`);
  if (c.serviceMethod) lines.push(`Delivered by: ${serviceMethodLabel(c.serviceMethod, rules)}`);
  return `${lines.join('\n')}\n\n${input.text.trim()}\n`;
}

/**
 * Log a message to or from the landlord. The text becomes the evidence file
 * (signed and timestamped). Messages written from a template move the issue
 * along: a first report, a follow-up, a final notice.
 */
export async function addMessage(
  fs: FileSystemPort,
  root: string,
  input: MessageInput,
  secrets: CaseSecrets,
  opts: { rules?: RtbRules; letters?: LetterSet } = {},
): Promise<EvidenceItem> {
  if (!input.text.trim()) throw new Error('The message is empty.');
  const rules = opts.rules ?? defaultRules;
  const letters = opts.letters ?? defaultLetters;
  const m = await loadCase(fs, root);
  const at = new Date(input.at ?? new Date()).toISOString();
  const template = input.templateId ? findTemplate(input.templateId, letters) : undefined;
  const c: Correspondence = {
    direction: input.direction,
    channel: input.channel,
    counterpart: input.counterpart?.trim() || 'Landlord',
    at,
    status: input.status ?? (input.direction === 'from-landlord' ? 'received' : 'sent'),
    ...(template ? { template: { id: template.id, version: letters.version } } : {}),
    ...(input.serviceMethod ? { serviceMethod: input.serviceMethod, deemedReceivedAt: deemedReceivedAt(input.serviceMethod, at, rules)! } : {}),
    ...(input.inReplyTo ? { inReplyTo: input.inReplyTo } : {}),
  };
  const firstLine = input.text.trim().split('\n').find((l) => l.trim())!.trim();
  const item = await addNote(
    fs,
    root,
    {
      kind: 'message',
      fileName: 'message.txt',
      title: input.title?.trim() || (template ? `${template.title} (${lowerFirst(CHANNEL_LABEL[c.channel])})` : messageTitle(c.direction, c.channel, c.counterpart)),
      text: messageFileText(input, c, m.timeZone, rules),
      significance: input.significance?.trim() || suggestedSignificance(c, m.timeZone),
      description: ((input.subject?.trim() ? `${input.subject.trim()}: ` : '') + firstLine).slice(0, 200),
      capturedAt: at,
      correspondence: c,
    },
    secrets,
  );
  if (c.direction === 'to-landlord') {
    const after = await loadCase(fs, root);
    advanceStage(after, template?.stage ?? (after.issue?.stage === 'capture' ? 'reported' : null), at);
    await saveCase(fs, root, after);
  }
  return (await loadCase(fs, root)).items.find((i) => i.id === item.id)!;
}

export interface CallInput {
  direction: 'to-landlord' | 'from-landlord';
  counterpart?: string;
  at?: Date | string;
  answered: boolean;
  minutes?: number;
  notes?: string;
  /** A call to the number the landlord gave for emergency repairs (RTA s. 33(3)(b)). */
  emergencyContact?: boolean;
}

/** Log a phone call. RT Buddy never reads the call log; the tenant enters it. */
export async function addCall(fs: FileSystemPort, root: string, input: CallInput, secrets: CaseSecrets): Promise<EvidenceItem> {
  const m = await loadCase(fs, root);
  const at = new Date(input.at ?? new Date()).toISOString();
  const counterpart = input.counterpart?.trim() || (input.emergencyContact ? 'Emergency contact' : 'Landlord');
  const c: Correspondence = {
    direction: input.direction,
    channel: 'call',
    counterpart,
    at,
    status: input.answered ? 'call-answered' : 'call-unanswered',
    ...(input.emergencyContact ? { emergencyContact: true } : {}),
  };
  const who = lowerFirst(counterpart);
  const title = input.direction === 'to-landlord' ? `Call to ${who}${input.answered ? '' : ' (no answer)'}` : `Call from ${who}`;
  const lines = [
    title,
    `Date: ${letterDate(at, m.timeZone)}, ${letterTime(at, m.timeZone)} (${m.timeZone})`,
    `Answered: ${input.answered ? 'yes' : 'no'}`,
    ...(input.minutes ? [`Length: about ${input.minutes} minute${input.minutes === 1 ? '' : 's'}`] : []),
    ...(input.emergencyContact ? ['Number called: the emergency contact the landlord gave'] : []),
  ];
  const notes = input.notes?.trim();
  const description = notes ? notes.split('\n')[0]!.slice(0, 200) : `${input.answered ? 'Answered' : 'No answer'}, ${letterDate(at, m.timeZone)} at ${letterTime(at, m.timeZone)}`;
  return addNote(
    fs,
    root,
    {
      kind: 'call',
      fileName: 'call.txt',
      title,
      text: `${lines.join('\n')}${notes ? `\n\nWhat was said:\n${notes}` : ''}\n`,
      significance: suggestedSignificance(c, m.timeZone),
      description,
      capturedAt: at,
      correspondence: c,
    },
    secrets,
  );
}

/** Mark an existing item (a shared screenshot, a PDF of an email) as correspondence. */
export async function markCorrespondence(
  fs: FileSystemPort,
  root: string,
  ref: string | number,
  c: Omit<Correspondence, 'at' | 'status' | 'counterpart'> & { at?: Date | string; status?: CorrespondenceStatus; counterpart?: string },
): Promise<EvidenceItem> {
  const m = await loadCase(fs, root);
  const item = m.items.find((i) => i.id === ref || i.seq === Number(ref));
  if (!item) throw new Error(`No evidence item ${ref}`);
  const at = new Date(c.at ?? item.capturedAt).toISOString();
  const full: Correspondence = {
    ...c,
    counterpart: c.counterpart?.trim() || 'Landlord',
    at,
    status: c.status ?? (c.direction === 'from-landlord' ? 'received' : 'sent'),
  };
  const updated = await updateEvidence(fs, root, item.id, {
    correspondence: full,
    ...(item.significance ? {} : { significance: suggestedSignificance(full, m.timeZone) }),
  });
  if (full.direction === 'to-landlord' && !full.proofOf) {
    const after = await loadCase(fs, root);
    advanceStage(after, after.issue?.stage === 'capture' ? 'reported' : null, at);
    await saveCase(fs, root, after);
  }
  return updated;
}

// --- Reading the log ------------------------------------------------------------

export function correspondenceLog(m: CaseManifest): EvidenceItem[] {
  return m.items.filter((i) => i.correspondence).sort((a, b) => a.correspondence!.at.localeCompare(b.correspondence!.at));
}

export function emergencyCalls(m: CaseManifest): EvidenceItem[] {
  return correspondenceLog(m).filter((i) => i.correspondence!.emergencyContact && i.correspondence!.direction === 'to-landlord');
}

/** Days since the first written message to the landlord, or null if none yet. */
export function daysSinceFirstReport(m: CaseManifest, now: Date = new Date()): number | null {
  const first = correspondenceLog(m).find((i) => i.correspondence!.direction === 'to-landlord' && i.kind !== 'call' && !i.correspondence!.proofOf);
  if (!first) return null;
  return Math.floor((now.getTime() - new Date(first.correspondence!.at).getTime()) / 86_400_000);
}

/** One row of the correspondence log in an evidence package. */
export interface CorrespondenceLogRow {
  at: string;
  direction: string;
  channel: string;
  summary: string;
  evidence: string;
  service?: string;
}

export function buildCorrespondenceLogDoc(
  m: CaseManifest,
  rows: CorrespondenceLogRow[],
  opts: { rtbFileNumber?: string | undefined; generatedAt: Date; usedTrac: boolean; letters?: LetterSet; rules?: RtbRules },
): Doc {
  const letters = opts.letters ?? defaultLetters;
  const rules = opts.rules ?? defaultRules;
  const blocks: Doc['blocks'] = [
    { type: 'h1', text: 'Correspondence log' },
    {
      type: 'p',
      text: 'Every message, letter and phone call between the tenant and the landlord in this evidence package, oldest first. Each entry points to its numbered evidence file, which holds the full message or a record of the call.',
    },
    {
      type: 'kv',
      rows: [
        ['RTB file number', opts.rtbFileNumber || '(not recorded)'],
        ['Problem', m.title],
        ['Entries', String(rows.length)],
        ['Prepared', localDate(opts.generatedAt.toISOString(), m.timeZone)],
      ],
    },
    { type: 'h2', text: 'Log' },
  ];
  for (const r of rows) {
    const kv: [string, string][] = [
      ['Date', r.at],
      ['Direction', r.direction],
      ['How', r.channel],
      ['Summary', r.summary],
      ['Evidence file', r.evidence],
    ];
    if (r.service) kv.push(['Delivery', r.service]);
    blocks.push({ type: 'entry', title: `${r.at} · ${r.direction} · ${r.channel}`, rows: kv });
  }
  const notes = [
    `Times are in ${m.timeZone}. For messages and calls, the date is the one the tenant confirmed when logging them; each file's signed record shows when it was added.`,
  ];
  if (opts.usedTrac) notes.push(`${letters.sources.trac?.attribution ?? ''} ${letters.sources.trac?.url ?? ''}`.trim());
  notes.push(`Prepared with RT Buddy. It does not give legal advice. RTB: ${rules.links.rtbHome}`);
  for (const text of notes) blocks.push({ type: 'note', text });
  return { title: 'Correspondence log', blocks };
}
