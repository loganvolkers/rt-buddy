import { attestationIsStale, itemStampStatus } from './case';
import { type CaseManifest, type DerivedFile, type EvidenceItem, type FileRef, extensionOf } from './model';
import { dedupeNames, evidenceFileName } from './naming';
import type { RtbRules } from './rules';
import { checkSize, formatBytes } from './size';

export type Severity = 'error' | 'warning' | 'info';

export interface PackageIssue {
  severity: Severity;
  code: string;
  message: string;
  seq?: number;
  itemId?: string;
}

/** One file that will go into the package. */
export interface PlannedFile {
  item: EvidenceItem;
  /** The original, or the derived copy chosen to fit the upload limit. */
  source: FileRef | DerivedFile;
  derived: boolean;
  fileName: string;
  part?: { part: number; of: number };
}

/**
 * Choose which file represents each item in the package and name it. An
 * original that is over the upload limit is replaced by its derived copies
 * (compressed, or split into parts) when they all fit.
 */
export function planPackage(manifest: CaseManifest, rules: RtbRules): PlannedFile[] {
  const planned: Omit<PlannedFile, 'fileName'>[] = [];
  for (const item of [...manifest.items].sort((a, b) => a.seq - b.seq)) {
    const fits = (f: FileRef) => checkSize(f, rules).ok;
    if (fits(item.original) || item.derived.length === 0) {
      planned.push({ item, source: item.original, derived: false });
      continue;
    }
    const split = item.derived.filter((d) => d.reason === 'split').sort((a, b) => (a.part ?? 0) - (b.part ?? 0));
    const whole = item.derived.filter((d) => d.reason !== 'split' && fits(d)).sort((a, b) => a.size - b.size)[0];
    if (whole) planned.push({ item, source: whole, derived: true });
    else if (split.length && split.every(fits)) {
      for (const d of split) planned.push({ item, source: d, derived: true, part: { part: d.part ?? 1, of: d.partCount ?? split.length } });
    } else planned.push({ item, source: item.original, derived: false });
  }
  const names = dedupeNames(
    planned.map((p) =>
      evidenceFileName(
        {
          seq: p.item.seq,
          title: p.item.title,
          capturedAt: p.item.capturedAt,
          extension: extensionOf(p.source.originalName) || extensionOf(p.source.path),
          ...(p.part ? { part: p.part } : {}),
        },
        rules,
        manifest.timeZone,
      ),
    ),
  );
  return planned.map((p, i) => ({ ...p, fileName: names[i]! }));
}

/** Everything that would stop the package being accepted, or weaken it. Run before every export. */
export function checkPackage(manifest: CaseManifest, rules: RtbRules, opts: { hasRtbFileNumber?: boolean } = {}): PackageIssue[] {
  const issues: PackageIssue[] = [];
  const add = (severity: Severity, code: string, message: string, item?: EvidenceItem) =>
    issues.push({ severity, code, message, ...(item ? { seq: item.seq, itemId: item.id } : {}) });

  if (manifest.items.length === 0) add('error', 'empty', 'The case has no evidence yet.');
  if (opts.hasRtbFileNumber === false) add('warning', 'no-file-number', 'No RTB file number is saved for this case. It will be left blank on the summary.');

  const seqs = manifest.items.map((i) => i.seq).sort((a, b) => a - b);
  if (seqs.some((s, i) => s !== i + 1)) add('error', 'numbering', 'Evidence numbers are not 1, 2, 3 ... in order. Re-number the items.');

  const plan = planPackage(manifest, rules);
  for (const item of [...manifest.items].sort((a, b) => a.seq - b.seq)) {
    const ev = rules.evidence;
    const ext = extensionOf(item.original.originalName);
    if (ev.disallowWebLinks && (item.kind === 'link' || ev.webLinkExtensions.includes(ext))) {
      add('error', 'web-link', `Item ${item.seq}: the RTB does not accept web links as evidence. Save the page as a PDF or take a screenshot, and add that instead.`, item);
    }
    if (ev.requireDescription && !item.description.trim()) add('error', 'no-description', `Item ${item.seq} ("${item.title}") needs a description of what it shows.`, item);
    if (ev.requireSignificance && !item.significance.trim()) add('error', 'no-significance', `Item ${item.seq} ("${item.title}") needs a note on why it matters to your case.`, item);
    if (ev.requireTimecodesFor.includes(item.kind) && item.keyPoints.length === 0) {
      add('error', 'no-timecodes', `Item ${item.seq} is ${item.kind === 'audio' ? 'an audio recording' : 'a video'}: add time codes for the key moments (for example 01:23 — landlord refuses repair).`, item);
    }
    const files = plan.filter((p) => p.item === item);
    for (const f of files) {
      const size = checkSize(f.source, rules);
      if (!size.ok) {
        const how = size.isVideo
          ? `compress it or split it into about ${size.partsNeeded} parts`
          : item.kind === 'audio'
            ? `compress it or split it into about ${size.partsNeeded} parts`
            : 'compress it (for photos, a smaller resolution or JPG quality usually works)';
        add('error', 'too-large', `Item ${item.seq} is ${formatBytes(size.size)}; the RTB limit is ${formatBytes(size.limit)}. Please ${how}.`, item);
      }
    }
    if (['.heic', '.heif'].includes(ext) && !files.some((f) => f.derived)) {
      add('warning', 'heic', `Item ${item.seq} is a HEIC photo, which some computers cannot open. Consider converting it to JPG.`, item);
    }
    const status = itemStampStatus(item);
    if (status === 'unstamped') add('warning', 'unstamped', `Item ${item.seq} has not been timestamped yet. Go online and stamp it so its proof can be checked later.`, item);
    if (status === 'pending') add('info', 'pending', `Item ${item.seq}: timestamp is waiting for a Bitcoin block (usually a few hours). Upgrade before exporting for a complete proof.`, item);
    if (attestationIsStale(item)) add('info', 'stale-attestation', `Item ${item.seq}: the title or description changed after it was signed. The signed record keeps the earlier text; you can sign again if you want it updated.`, item);
  }
  // Most severe first, then by evidence number, so the things to fix lead.
  const rank: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  return issues
    .map((issue, i) => ({ issue, i }))
    .sort((a, b) => rank[a.issue.severity] - rank[b.issue.severity] || (a.issue.seq ?? 0) - (b.issue.seq ?? 0) || a.i - b.i)
    .map(({ issue }) => issue);
}

export function hasErrors(issues: PackageIssue[]): boolean {
  return issues.some((i) => i.severity === 'error');
}
