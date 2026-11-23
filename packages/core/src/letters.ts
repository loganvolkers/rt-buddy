import lettersJson from '../templates/bc-letters.2026-1.json';
import type { CaseManifest, EvidenceItem, IssueStage, TenancyDetails } from './model';

/**
 * Letters and messages to the landlord, filled in from the case. The wording
 * lives in templates/bc-letters.<version>.json, not in code. Letters whose
 * source is "trac" reproduce TRAC's template letters with attribution (see
 * templates/NOTICE.md).
 */

export interface LetterField {
  key: string;
  label: string;
  help?: string;
  multiline?: boolean;
  type?: 'text' | 'date' | 'number';
  /** How to fill the field from the case: see prefillValues. */
  prefill?: string;
  optional?: boolean;
}

export interface LetterSource {
  org: string;
  title?: string;
  url?: string;
  /** Every change made to the organisation's wording, apart from filling in its blanks. */
  changes?: string[];
  /** SHA-256 of the original letter's text when it was copied (see scripts/check-trac-letters.mjs). */
  textSha256?: string;
  adaptedFrom?: LetterSource;
}

export interface LetterTemplate {
  id: string;
  title: string;
  summary: string;
  source: LetterSource;
  issueTypes: string[];
  /** Sending this letter moves the issue to this stage. */
  stage: IssueStage | null;
  /** A notice that should be delivered by an RTB method of service, not just texted. */
  formal: boolean;
  /** Which service rules apply when formal: most records, or the dispute application package (RTA s. 89). */
  serviceKind?: 'general' | 'disputeApplication';
  subject: string;
  fields: LetterField[];
  /** Paragraphs. Empty ones (after filling in) are dropped. */
  body: string[];
  /** A text-message version. */
  short?: string;
}

export interface IssueTypeInfo {
  id: string;
  label: string;
  glyph: string;
  /** Id of the template to start with. */
  first: string;
  /** RT Buddy's suggested days before checking in. Not a legal deadline. */
  checkInDays: number | null;
  example: string;
  emergency?: boolean;
}

export interface LetterSourceInfo {
  name: string;
  url?: string;
  retrievedAt?: string;
  attribution: string;
  disclaimer?: string;
}

export interface LetterSet {
  id: string;
  version: string;
  jurisdiction: string;
  reviewedAt: string | null;
  sources: Record<string, LetterSourceInfo>;
  letter: { header: string; footer: string };
  issueTypes: IssueTypeInfo[];
  templates: LetterTemplate[];
}

/** Placeholders every letter may use without declaring them as fields. */
export const COMMON_FIELDS: Record<string, string> = {
  title: 'Letter title',
  today: "Today's date",
  tenantName: 'Your name',
  tenantAddress: 'Your address',
  landlordName: "Landlord's name",
  landlordAddress: "Landlord's address",
  issueTitle: 'The problem',
  serviceMethod: 'How you are delivering it',
  deliveredOn: 'Date you deliver it',
};

const PLACEHOLDER = /\{\{([#/]?)([A-Za-z0-9]+)\}\}/g;

export function placeholdersIn(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[2]!);
}

/** Throws with a readable message if the letters file is inconsistent. */
export function parseLetters(input: unknown): LetterSet {
  const set = input as LetterSet;
  const problems: string[] = [];
  if (typeof set?.id !== 'string' || typeof set?.version !== 'string') problems.push('id and version must be strings');
  if (!Array.isArray(set?.templates) || !Array.isArray(set?.issueTypes)) problems.push('templates and issueTypes must be arrays');
  else {
    const ids = new Set(set.templates.map((t) => t.id));
    if (ids.size !== set.templates.length) problems.push('template ids must be unique');
    for (const it of set.issueTypes) if (!ids.has(it.first)) problems.push(`issue type ${it.id}: unknown first template ${it.first}`);
    for (const t of set.templates) {
      if (!set.sources?.[t.source?.org]) problems.push(`${t.id}: unknown source ${t.source?.org}`);
      const known = new Set([...Object.keys(COMMON_FIELDS), ...t.fields.map((f) => f.key)]);
      for (const text of [t.subject, ...t.body, t.short ?? '']) {
        for (const key of placeholdersIn(text)) if (!known.has(key)) problems.push(`${t.id}: placeholder {{${key}}} is not a field`);
        const opens = (text.match(/\{\{#/g) ?? []).length;
        const closes = (text.match(/\{\{\//g) ?? []).length;
        if (opens !== closes) problems.push(`${t.id}: unbalanced {{#…}} section`);
      }
      for (const it of t.issueTypes) if (!set.issueTypes.some((x) => x.id === it)) problems.push(`${t.id}: unknown issue type ${it}`);
    }
  }
  if (problems.length) throw new Error(`Invalid letters file: ${problems.join('; ')}`);
  return set;
}

export const defaultLetters: LetterSet = parseLetters(lettersJson);

/**
 * Fill {{key}} placeholders. {{#key}}…{{/key}} is kept only when key has a
 * value. A key with no value becomes blank(key), e.g. "[Your name]", so the
 * gap is obvious in the preview.
 */
export function fillPlaceholders(text: string, values: Record<string, string | undefined>, blank: (key: string) => string): string {
  const has = (k: string) => Boolean(values[k]?.trim());
  let out = text;
  // Innermost sections first, so nested sections work.
  const section = /\{\{#([A-Za-z0-9]+)\}\}((?:(?!\{\{#)[\s\S])*?)\{\{\/\1\}\}/;
  for (let m = section.exec(out); m; m = section.exec(out)) out = out.slice(0, m.index) + (has(m[1]!) ? m[2]! : '') + out.slice(m.index + m[0].length);
  return out.replace(/\{\{([A-Za-z0-9]+)\}\}/g, (_, k: string) => (has(k) ? values[k]!.trim() : blank(k)));
}

export interface RenderedLetter {
  subject: string;
  /** The full letter: header, body and sign-off, as TRAC lays it out. */
  letter: string;
  /** The text-message version, when the template has one. */
  short?: string;
  /** Labels of required fields that are still empty. */
  missing: string[];
  attribution: string;
}

export function fieldLabel(t: LetterTemplate, key: string): string {
  return t.fields.find((f) => f.key === key)?.label ?? COMMON_FIELDS[key] ?? key;
}

export function renderLetter(t: LetterTemplate, values: Record<string, string | undefined>, set: LetterSet = defaultLetters): RenderedLetter {
  const v: Record<string, string | undefined> = { ...values, title: values.title ?? t.title };
  const blank = (k: string) => `[${fieldLabel(t, k)}]`;
  const used = new Set<string>();
  const track = (text: string) => {
    // Only placeholders outside of optional sections are required.
    const outside = text.replace(/\{\{#([A-Za-z0-9]+)\}\}[\s\S]*?\{\{\/\1\}\}/g, '');
    for (const k of placeholdersIn(outside)) used.add(k);
  };
  const paragraphs = t.body.map((p) => (track(p), fillPlaceholders(p, v, blank).trim())).filter(Boolean);
  for (const text of [set.letter.header, set.letter.footer, t.subject]) track(text);
  const letter = [fillPlaceholders(set.letter.header, v, blank), ...paragraphs, fillPlaceholders(set.letter.footer, v, blank)].join('\n\n');
  const optional = new Set(t.fields.filter((f) => f.optional).map((f) => f.key));
  const missing = [...used].filter((k) => !optional.has(k) && k !== 'serviceMethod' && k !== 'deliveredOn' && !v[k]?.trim()).map((k) => fieldLabel(t, k));
  const source = set.sources[t.source.org];
  const attribution =
    t.source.org === 'trac' ? `${source?.attribution ?? 'Wording from TRAC.'} Original: “${t.source.title ?? t.title}”, ${t.source.url ?? source?.url ?? ''}`.trim() : (source?.attribution ?? '');
  return {
    subject: fillPlaceholders(t.subject, v, blank),
    letter,
    ...(t.short ? { short: fillPlaceholders(t.short, v, blank).replace(/\s+/g, ' ').trim() } : {}),
    missing: [...new Set(missing)],
    attribution,
  };
}

export function findTemplate(id: string, set: LetterSet = defaultLetters): LetterTemplate {
  const t = set.templates.find((x) => x.id === id);
  if (!t) throw new Error(`No letter template ${id}`);
  return t;
}

export function issueTypeInfo(id: string | undefined, set: LetterSet = defaultLetters): IssueTypeInfo {
  return set.issueTypes.find((x) => x.id === id) ?? set.issueTypes.find((x) => x.id === 'other')!;
}

const STAGE_RANK: Record<string, number> = { reported: 1, 'following-up': 2, 'final-notice': 3, served: 4, resolved: 5 };

/** Templates that fit an issue type: the recommended first letter, then the rest in the order of the process. */
export function templatesFor(issueType: string | undefined, set: LetterSet = defaultLetters): LetterTemplate[] {
  const info = issueTypeInfo(issueType, set);
  const fits = set.templates.filter((t) => t.issueTypes.includes(info.id));
  return fits.sort((a, b) => {
    if (a.id === info.first) return -1;
    if (b.id === info.first) return 1;
    return (STAGE_RANK[a.stage ?? ''] ?? 9) - (STAGE_RANK[b.stage ?? ''] ?? 9);
  });
}

/** The letter RT Buddy suggests next, from where the issue is. Null when the next step is not a letter. */
export function suggestedTemplate(manifest: CaseManifest, set: LetterSet = defaultLetters): LetterTemplate | null {
  const issue = manifest.issue;
  if (!issue) return null;
  const info = issueTypeInfo(issue.type, set);
  const sentToLandlord = manifest.items.some((i) => i.correspondence?.direction === 'to-landlord');
  switch (issue.stage) {
    case 'capture':
      return sentToLandlord ? findTemplate('rtb-follow-up', set) : findTemplate(info.first, set);
    case 'reported':
      return findTemplate('rtb-follow-up', set);
    case 'following-up':
      return findTemplate('rtb-final-notice', set);
    case 'applied':
      return findTemplate('rtb-notice-of-proceeding-cover', set);
    default:
      return null;
  }
}

// --- Dates as letters write them ---------------------------------------------

function fmt(d: Date, timeZone: string, opts: Intl.DateTimeFormatOptions): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { ...opts, timeZone }).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-CA', opts).format(d);
  }
}

/** "November 14, 2026" */
export function letterDate(when: Date | string, timeZone: string): string {
  return fmt(new Date(when), timeZone, { year: 'numeric', month: 'long', day: 'numeric' });
}

/** "3:15 p.m." */
export function letterTime(when: Date | string, timeZone: string): string {
  return fmt(new Date(when), timeZone, { hour: 'numeric', minute: '2-digit' });
}

// --- Filling a letter in from the case ----------------------------------------

export interface LetterContext {
  manifest: CaseManifest;
  tenancy?: TenancyDetails | undefined;
  rtbFileNumber?: string | undefined;
  now?: Date;
}

function correspondenceItems(manifest: CaseManifest): EvidenceItem[] {
  return manifest.items.filter((i) => i.correspondence).sort((a, b) => a.correspondence!.at.localeCompare(b.correspondence!.at));
}

/** Values for the common placeholders and each field's prefill rule. The tenant can change any of them. */
export function prefillValues(t: LetterTemplate, ctx: LetterContext): Record<string, string> {
  const { manifest, tenancy = {} } = ctx;
  const tz = manifest.timeZone;
  const now = ctx.now ?? new Date();
  const log = correspondenceItems(manifest);
  const toLandlord = log.filter((i) => i.correspondence!.direction === 'to-landlord' && i.kind !== 'call');
  const fromLandlord = log.filter((i) => i.correspondence!.direction === 'from-landlord');
  const emergency = log.filter((i) => i.correspondence!.emergencyContact);
  const calls = log.filter((i) => i.correspondence!.channel === 'call');
  const day = (iso: string) => letterDate(iso, tz);
  const problem = manifest.issue?.detail?.trim() ?? '';

  const values: Record<string, string> = {
    today: letterDate(now, tz),
    tenantName: tenancy.tenantName ?? '',
    tenantAddress: tenancy.tenantAddress ?? '',
    landlordName: tenancy.landlordName ?? '',
    landlordAddress: tenancy.landlordAddress ?? '',
    issueTitle: manifest.title,
  };
  const rule = (r: string): string => {
    const inDays = /^inDays:(\d+)$/.exec(r);
    if (inDays) return letterDate(new Date(now.getTime() + Number(inDays[1]) * 86_400_000), tz);
    const call = /^emergencyCall([12])(Time|Date)$/.exec(r);
    if (call) {
      const c = emergency[Number(call[1]) - 1];
      if (!c) return '';
      return call[2] === 'Time' ? letterTime(c.correspondence!.at, tz) : day(c.correspondence!.at);
    }
    switch (r) {
      case 'problem':
        return problem || manifest.title;
      case 'issueTitle':
        return manifest.title;
      case 'today':
        return letterDate(now, tz);
      case 'firstReportOn':
        return toLandlord[0] ? day(toLandlord[0].correspondence!.at) : '';
      case 'laterReportDates':
        return toLandlord.slice(1).map((i) => day(i.correspondence!.at)).filter((d, n, a) => a.indexOf(d) === n).join(', ');
      case 'statusText': {
        const first = toLandlord[0]?.correspondence!.at;
        const replied = first ? fromLandlord.some((i) => i.correspondence!.at > first) : false;
        return replied ? 'the problem has not been resolved.' : 'I have not received a reply, and the problem has not been resolved.';
      }
      case 'emergencyCallTimes': {
        if (!emergency.length) return '';
        const days = [...new Set(emergency.map((c) => day(c.correspondence!.at)))];
        const times = emergency.map((c) => letterTime(c.correspondence!.at, tz));
        const list = times.length > 1 ? `${times.slice(0, -1).join(', ')} and ${times[times.length - 1]}` : times[0]!;
        return days.length === 1 ? `${list} on ${days[0]}` : emergency.map((c) => `${letterTime(c.correspondence!.at, tz)} on ${day(c.correspondence!.at)}`).join(' and ');
      }
      case 'lastCallWhen': {
        const c = calls[calls.length - 1];
        return c ? `${day(c.correspondence!.at)} at ${letterTime(c.correspondence!.at, tz)}` : '';
      }
      case 'fileNumber':
        return ctx.rtbFileNumber ?? '';
      default:
        return '';
    }
  };
  for (const f of t.fields) if (f.prefill) values[f.key] = rule(f.prefill);
  return values;
}
