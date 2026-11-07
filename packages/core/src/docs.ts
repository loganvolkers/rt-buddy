import { PDFDocument, type PDFFont, type PDFPage, StandardFonts, rgb } from 'pdf-lib';

/** A tiny document model rendered to both HTML and PDF, so the two never drift apart. */
export type Block =
  | { type: 'h1' | 'h2' | 'h3' | 'p' | 'note'; text: string }
  | { type: 'kv'; rows: [string, string][] }
  | { type: 'list'; items: string[]; ordered?: boolean }
  | { type: 'code'; text: string }
  | { type: 'entry'; title: string; rows: [string, string][] }
  | { type: 'rule' };

export interface Doc {
  title: string;
  lang?: string;
  blocks: Block[];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(s: string): string {
  return esc(s).replace(/https?:\/\/[^\s<)]+/g, (u) => `<a href="${u}">${u}</a>`).replace(/`([^`]+)`/g, '<code>$1</code>');
}

const CSS = `
:root { color-scheme: light dark; --fg:#111; --bg:#fff; --muted:#555; --line:#ccc; --code:#f3f3f3; }
@media (prefers-color-scheme: dark) { :root { --fg:#eee; --bg:#121212; --muted:#aaa; --line:#444; --code:#1e1e1e; } }
* { box-sizing: border-box; }
body { font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--fg); background: var(--bg); max-width: 60rem; margin: 0 auto; padding: 1.5rem 1rem 4rem; }
h1 { font-size: 1.7rem; margin: 0 0 1rem; } h2 { font-size: 1.3rem; margin: 2rem 0 .5rem; } h3 { font-size: 1.1rem; margin: 1.5rem 0 .25rem; }
a { color: inherit; } code, pre { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: .9em; background: var(--code); border-radius: 4px; }
code { padding: 0 .25em; word-break: break-all; } pre { padding: .75rem; overflow-x: auto; white-space: pre-wrap; word-break: break-all; }
dl { display: grid; grid-template-columns: minmax(9rem, max-content) 1fr; gap: .25rem 1rem; margin: .5rem 0; }
dt { font-weight: 600; } dd { margin: 0; overflow-wrap: anywhere; }
.entry { border: 1px solid var(--line); border-radius: 6px; padding: .75rem 1rem; margin: 1rem 0; break-inside: avoid; }
.entry h3 { margin-top: 0; } .note { color: var(--muted); font-size: .95rem; } hr { border: 0; border-top: 1px solid var(--line); margin: 2rem 0; }
@media (max-width: 40rem) { dl { grid-template-columns: 1fr; } dt { margin-top: .5rem; } }
@media print { body { max-width: none; } a { text-decoration: none; } }
`;

export function renderHtml(doc: Doc): string {
  const body = doc.blocks
    .map((b) => {
      switch (b.type) {
        case 'h1':
        case 'h2':
        case 'h3':
          return `<${b.type}>${inline(b.text)}</${b.type}>`;
        case 'p':
          return `<p>${inline(b.text)}</p>`;
        case 'note':
          return `<p class="note">${inline(b.text)}</p>`;
        case 'kv':
          return `<dl>${b.rows.map(([k, v]) => `<dt>${inline(k)}</dt><dd>${inline(v).replace(/\n/g, '<br>')}</dd>`).join('')}</dl>`;
        case 'list': {
          const tag = b.ordered ? 'ol' : 'ul';
          return `<${tag}>${b.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${tag}>`;
        }
        case 'code':
          return `<pre><code>${esc(b.text)}</code></pre>`;
        case 'entry':
          return `<section class="entry"><h3>${inline(b.title)}</h3><dl>${b.rows
            .map(([k, v]) => `<dt>${inline(k)}</dt><dd>${inline(v).replace(/\n/g, '<br>')}</dd>`)
            .join('')}</dl></section>`;
        case 'rule':
          return '<hr>';
      }
    })
    .join('\n');
  return `<!doctype html>
<html lang="${doc.lang ?? 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(doc.title)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}

// --- PDF -------------------------------------------------------------------

// Characters the standard PDF fonts (WinAnsi) can draw beyond Latin-1.
const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
const REPLACE: Record<string, string> = { '→': '->', '←': '<-', '✓': 'OK', '✗': 'X', '≤': '<=', '≥': '>=', ' ': ' ', '\t': '    ' };

/** Standard PDF fonts only cover Western European text; anything else becomes "?". (HTML output has no such limit.) */
export function toWinAnsi(s: string): string {
  let out = '';
  for (const ch of s.normalize('NFC')) {
    const c = ch.codePointAt(0)!;
    if (REPLACE[ch] !== undefined) out += REPLACE[ch];
    else if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa1 && c <= 0xff) || WIN_ANSI_EXTRA.has(ch) || ch === '\n') out += ch;
    else out += '?';
  }
  return out;
}

const PAGE = { w: 612, h: 792, margin: 54 };

class PdfWriter {
  page!: PDFPage;
  y = 0;
  pages: PDFPage[] = [];
  constructor(
    readonly pdf: PDFDocument,
    readonly fonts: { regular: PDFFont; bold: PDFFont; mono: PDFFont },
  ) {
    this.newPage();
  }

  newPage() {
    this.page = this.pdf.addPage([PAGE.w, PAGE.h]);
    this.pages.push(this.page);
    this.y = PAGE.h - PAGE.margin;
  }

  ensure(h: number) {
    if (this.y - h < PAGE.margin + 20) this.newPage();
  }

  wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const lines: string[] = [];
    for (const para of toWinAnsi(text.replace(/`([^`]+)`/g, '$1')).split('\n')) {
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        if (!word) continue;
        const candidate = line + word;
        if (font.widthOfTextAtSize(candidate, size) <= width) {
          line = candidate;
          continue;
        }
        if (line.trim()) lines.push(line.trimEnd());
        line = word.trimStart();
        // Hard-break words wider than the line (hashes, long URLs).
        while (font.widthOfTextAtSize(line, size) > width) {
          let n = line.length;
          while (n > 1 && font.widthOfTextAtSize(line.slice(0, n), size) > width) n--;
          lines.push(line.slice(0, n));
          line = line.slice(n);
        }
      }
      lines.push(line.trimEnd());
    }
    return lines;
  }

  text(text: string, opts: { font?: PDFFont; size?: number; indent?: number; gap?: number; color?: [number, number, number] } = {}) {
    const font = opts.font ?? this.fonts.regular;
    const size = opts.size ?? 10.5;
    const indent = opts.indent ?? 0;
    const lh = size * 1.35;
    for (const line of this.wrap(text, font, size, PAGE.w - PAGE.margin * 2 - indent)) {
      this.ensure(lh);
      this.page.drawText(line, { x: PAGE.margin + indent, y: this.y - size, size, font, color: rgb(...(opts.color ?? [0, 0, 0])) });
      this.y -= lh;
    }
    this.y -= opts.gap ?? 4;
  }

  kv(rows: [string, string][], indent = 0) {
    const keyW = 120;
    for (const [k, v] of rows) {
      const size = 10;
      const lh = size * 1.35;
      const vLines = this.wrap(v || '-', this.fonts.regular, size, PAGE.w - PAGE.margin * 2 - indent - keyW);
      this.ensure(lh * Math.min(vLines.length, 3));
      const kLines = this.wrap(k, this.fonts.bold, size, keyW - 8);
      const startY = this.y;
      kLines.forEach((l, i) => this.page.drawText(l, { x: PAGE.margin + indent, y: startY - size - i * lh, size, font: this.fonts.bold }));
      for (const l of vLines) {
        this.ensure(lh);
        this.page.drawText(l, { x: PAGE.margin + indent + keyW, y: this.y - size, size, font: this.fonts.regular });
        this.y -= lh;
      }
      this.y = Math.min(this.y, startY - kLines.length * lh);
      this.y -= 2;
    }
    this.y -= 4;
  }

  rule() {
    this.ensure(12);
    this.page.drawLine({ start: { x: PAGE.margin, y: this.y - 4 }, end: { x: PAGE.w - PAGE.margin, y: this.y - 4 }, thickness: 0.5, color: rgb(0.7, 0.7, 0.7) });
    this.y -= 12;
  }
}

export async function renderPdf(doc: Doc, opts: { createdAt?: Date } = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const when = opts.createdAt ?? new Date();
  pdf.setTitle(toWinAnsi(doc.title), { showInWindowTitleBar: true });
  pdf.setLanguage(doc.lang ?? 'en-CA');
  pdf.setCreator('RT Buddy');
  pdf.setProducer('RT Buddy (pdf-lib)');
  pdf.setCreationDate(when);
  pdf.setModificationDate(when);
  const fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    mono: await pdf.embedFont(StandardFonts.Courier),
  };
  const w = new PdfWriter(pdf, fonts);
  for (const b of doc.blocks) {
    switch (b.type) {
      case 'h1':
        w.text(b.text, { font: fonts.bold, size: 18, gap: 8 });
        break;
      case 'h2':
        w.y -= 8;
        w.ensure(40);
        w.text(b.text, { font: fonts.bold, size: 14, gap: 4 });
        break;
      case 'h3':
        w.ensure(30);
        w.text(b.text, { font: fonts.bold, size: 12 });
        break;
      case 'p':
        w.text(b.text, { gap: 6 });
        break;
      case 'note':
        w.text(b.text, { size: 9.5, color: [0.3, 0.3, 0.3], gap: 6 });
        break;
      case 'kv':
        w.kv(b.rows);
        break;
      case 'list':
        b.items.forEach((item, i) => w.text(`${b.ordered ? `${i + 1}.` : '•'} ${item}`, { indent: 12, gap: 2 }));
        w.y -= 4;
        break;
      case 'code':
        w.text(b.text, { font: fonts.mono, size: 9, indent: 12, gap: 6 });
        break;
      case 'entry':
        w.ensure(60);
        w.text(b.title, { font: fonts.bold, size: 11.5, gap: 2 });
        w.kv(b.rows, 8);
        w.rule();
        break;
      case 'rule':
        w.rule();
        break;
    }
  }
  const total = w.pages.length;
  w.pages.forEach((p, i) => {
    const label = `${toWinAnsi(doc.title)} - page ${i + 1} of ${total}`;
    p.drawText(label, { x: PAGE.margin, y: PAGE.margin / 2, size: 8, font: fonts.regular, color: rgb(0.4, 0.4, 0.4) });
  });
  return pdf.save();
}
