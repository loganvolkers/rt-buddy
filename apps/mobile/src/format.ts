import { type CaseManifest, type EvidenceItem, itemStampStatus, localDate } from '@rt-buddy/core';

/** Emoji and short word for each kind of evidence. */
export const KIND: Record<string, { glyph: string; word: string }> = {
  photo: { glyph: '📷', word: 'Photo' },
  video: { glyph: '🎥', word: 'Video' },
  audio: { glyph: '🎙️', word: 'Audio' },
  document: { glyph: '📄', word: 'Document' },
  screenshot: { glyph: '📱', word: 'Screenshot' },
  note: { glyph: '📝', word: 'Note' },
  link: { glyph: '🔗', word: 'Web link' },
  message: { glyph: '💬', word: 'Message' },
  call: { glyph: '📞', word: 'Phone call' },
};
export const kindOf = (k: string) => KIND[k] ?? { glyph: '📎', word: k };

function fmt(iso: string, timeZone: string, opts: Intl.DateTimeFormatOptions, locale: string): string | null {
  try {
    return new Intl.DateTimeFormat(locale, { ...opts, timeZone }).format(new Date(iso));
  } catch {
    return null;
  }
}

/** "Mon 15 Jan 2024": the month in words, so the day and month are never confused. */
export function friendlyDay(iso: string, timeZone: string): string {
  return fmt(iso, timeZone, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB') ?? localDate(iso, timeZone);
}

/** "6:30 PM" */
export function friendlyTime(iso: string, timeZone: string): string {
  return fmt(iso, timeZone, { hour: 'numeric', minute: '2-digit' }, 'en-US') ?? '';
}

/** "today", "yesterday", or a friendly day. */
export function relativeDay(iso: string, timeZone: string): string {
  const day = localDate(iso, timeZone);
  const now = new Date();
  if (day === localDate(now.toISOString(), timeZone)) return 'today';
  if (day === localDate(new Date(now.getTime() - 86_400_000).toISOString(), timeZone)) return 'yesterday';
  return friendlyDay(iso, timeZone);
}

/** What an item still needs before it is ready for the RTB, in plain words. */
export function missingDetails(item: EvidenceItem): string[] {
  return [!item.description.trim() && 'what it shows', !item.significance.trim() && 'why it matters'].filter(Boolean) as string[];
}

export function itemReady(item: EvidenceItem): boolean {
  return missingDetails(item).length === 0 && itemStampStatus(item) === 'confirmed';
}

export function stampCounts(manifest: CaseManifest) {
  const n = { confirmed: 0, pending: 0, unstamped: 0 };
  for (const i of manifest.items) n[itemStampStatus(i)]++;
  return n;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export type NextStep =
  | { kind: 'empty' }
  | { kind: 'finish'; item: EvidenceItem; missing: string[] }
  | { kind: 'stamp'; count: number }
  | { kind: 'wait'; count: number }
  | { kind: 'ready' };

/** The single most useful thing to do next on a case. */
export function nextStep(manifest: CaseManifest): NextStep {
  if (manifest.items.length === 0) return { kind: 'empty' };
  const bySeq = [...manifest.items].sort((a, b) => a.seq - b.seq);
  const unfinished = bySeq.find((i) => missingDetails(i).length > 0);
  if (unfinished) return { kind: 'finish', item: unfinished, missing: missingDetails(unfinished) };
  const n = stampCounts(manifest);
  if (n.unstamped) return { kind: 'stamp', count: n.unstamped };
  if (n.pending) return { kind: 'wait', count: n.pending };
  return { kind: 'ready' };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-11-14 15:05" in the phone's own time, for a date-and-time field. */
export function whenInput(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Read "2026-11-14 15:05", "2026-11-14 3:05 pm" or "2026-11-14" (phone time). Null if it is not a real date. */
export function parseWhen(text: string): Date | null {
  const m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]+(\d{1,2})(?::(\d{2}))?\s*([ap]\.?m\.?)?)?\s*$/i.exec(text);
  if (!m) return null;
  let h = m[4] ? Number(m[4]) : 12;
  const min = m[5] ? Number(m[5]) : 0;
  const ampm = m[6]?.toLowerCase().replace(/\./g, '');
  if (ampm === 'pm' && h < 12) h += 12;
  if (ampm === 'am' && h === 12) h = 0;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, min);
  if (d.getMonth() !== Number(m[2]) - 1 || h > 23 || min > 59) return null;
  return d;
}

/** The time in a screenshot's file name, e.g. Screenshot_20261114-093012.png (Android) — phone time. */
export function timeFromFileName(name: string): Date | null {
  const m = /(20\d{2})[-_]?(\d{2})[-_]?(\d{2})[-_ ]?(?:at[ _])?(\d{2})[-_.:]?(\d{2})[-_.:]?(\d{2})/.exec(name);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
  return Number.isNaN(d.getTime()) || d.getMonth() !== Number(m[2]) - 1 ? null : d;
}

/**
 * Check a "when was it sent" field: a real date and time, and not in the
 * future (a future time is almost always a typo). Returns the date or a message.
 */
export function checkPastWhen(text: string, now: Date = new Date()): { at: Date } | { error: string } {
  const at = parseWhen(text);
  if (!at) return { error: 'Write the date and time like 2026-11-14 15:05.' };
  if (at.getTime() > now.getTime() + 10 * 60_000) return { error: 'That time is in the future. Check the date and time.' };
  return { at };
}
