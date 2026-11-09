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
