import type { RtbRules } from './rules';

/** Turn a title into "Living-room-carpet-stain": words joined by hyphens, first letter capitalised, safe on every file system. */
export function slugifyTitle(title: string): string {
  const ascii = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’`]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  if (!ascii) return 'Evidence';
  return ascii.charAt(0).toUpperCase() + ascii.slice(1);
}

/** Calendar date (YYYY-MM-DD) of an instant in a given IANA time zone. */
export function localDate(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date: ${iso}`);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export interface NameInput {
  seq: number;
  title: string;
  capturedAt: string;
  extension: string;
  /** e.g. { part: 1, of: 3 } for split recordings. */
  part?: { part: number; of: number };
}

/**
 * Build a descriptive RTB file name such as "01-Living-room-carpet-stain-2023-02-02.jpg"
 * from the pattern in the rules file. Long titles are trimmed so the whole name fits maxLength.
 */
export function evidenceFileName(input: NameInput, rules: RtbRules, timeZone: string): string {
  const { pattern, seqPad, maxLength } = rules.fileName;
  const ext = input.extension.startsWith('.') || input.extension === '' ? input.extension.toLowerCase() : `.${input.extension.toLowerCase()}`;
  const seq = String(input.seq).padStart(seqPad, '0');
  const date = localDate(input.capturedAt, timeZone);
  const partSuffix = input.part && input.part.of > 1 ? `-part${input.part.part}of${input.part.of}` : '';
  const render = (title: string) =>
    pattern.replace('{seq}', seq).replace('{title}', title).replace('{date}', date) + partSuffix + ext;
  let title = slugifyTitle(input.title);
  const overflow = render(title).length - maxLength;
  if (overflow > 0) {
    title = title.slice(0, Math.max(8, title.length - overflow)).replace(/-+$/, '');
  }
  return render(title);
}

/**
 * Make names unique within one package (ignoring case, as Windows and macOS
 * do) by appending -2, -3 ... before the extension. The first occurrence of a
 * name keeps it, and a generated name never collides with any other name.
 */
export function dedupeNames(names: string[]): string[] {
  const lower = (n: string) => n.toLowerCase();
  const originals = new Set(names.map(lower));
  const taken = new Set<string>();
  return names.map((n) => {
    if (!taken.has(lower(n))) {
      taken.add(lower(n));
      return n;
    }
    const dot = n.lastIndexOf('.');
    for (let i = 2; ; i++) {
      const candidate = dot > 0 ? `${n.slice(0, dot)}-${i}${n.slice(dot)}` : `${n}-${i}`;
      if (!taken.has(lower(candidate)) && !originals.has(lower(candidate))) {
        taken.add(lower(candidate));
        return candidate;
      }
    }
  });
}

/** Folder-safe slug for a case directory. */
export function caseFolderName(title: string): string {
  return slugifyTitle(title).toLowerCase().slice(0, 60);
}
