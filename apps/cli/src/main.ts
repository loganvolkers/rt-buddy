import { open as openFile, readFile, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { Command, Option } from 'commander';
import {
  type CaseSecrets,
  DEFAULT_OTS_CONFIG,
  type KeyPoint,
  type OtsConfig,
  type PackageIssue,
  PackageHasErrors,
  type RtbRules,
  addEvidence,
  addNote,
  attestationIsStale,
  caseFolderName,
  checkPackage,
  createCase,
  defaultRules,
  exportPackage,
  findItem,
  formatBytes,
  guessKind,
  hasErrors,
  importCaseBackup,
  isCaseFolder,
  itemStampStatus,
  loadCase,
  localDate,
  moveEvidence,
  packageFolderName,
  parseRules,
  readExifCaptureDate,
  reattest,
  removeEvidence,
  stampCase,
  unlockCase,
  updateEvidence,
  updateRtbDetails,
  upgradeCase,
  verifyCase,
  writeCaseBackup,
  zipDirectory,
} from '@rt-buddy/core';
import { fitItem, haveFfmpeg } from './fit';
import { NodeFileSystem, nodeFetch } from './node-fs';
import { getPassphrase } from './prompt';

const fs = new NodeFileSystem();
// Replaced at build time with the version in package.json (see build.mjs).
declare const __RTB_VERSION__: string;
const VERSION = __RTB_VERSION__;

interface GlobalOpts {
  case?: string;
  rules?: string;
}

function caseDir(cmd: Command): string {
  const g = cmd.optsWithGlobals() as GlobalOpts;
  return resolve(g.case ?? process.env.RTB_CASE ?? '.');
}

async function rulesFor(cmd: Command): Promise<RtbRules> {
  const g = cmd.optsWithGlobals() as GlobalOpts;
  const path = g.rules ?? process.env.RTB_RULES;
  return path ? parseRules(JSON.parse(await readFile(path, 'utf8'))) : defaultRules;
}

async function requireCase(cmd: Command): Promise<string> {
  const dir = caseDir(cmd);
  if (!(await isCaseFolder(fs, dir))) {
    throw new Error(`No case here (${dir}). Use --case <folder>, set RTB_CASE, or run "rtb case new".`);
  }
  return dir;
}

async function secretsFor(dir: string): Promise<CaseSecrets> {
  return unlockCase(fs, dir, { passphrase: await getPassphrase() });
}

/** Calendars come from --calendar or RTB_CALENDARS (used for testing); otherwise the public defaults. */
function otsConfig(cmd: Command): OtsConfig {
  const fromFlag = (cmd.opts().calendar as string[] | undefined) ?? [];
  const fromEnv = (process.env.RTB_CALENDARS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const list = fromFlag.length ? fromFlag : fromEnv;
  if (!list.length) return DEFAULT_OTS_CONFIG;
  return { ...DEFAULT_OTS_CONFIG, calendars: list, upgradeWhitelist: list, minCalendars: Math.min(2, list.length) };
}

function parseKeyPoint(s: string): KeyPoint {
  const m = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2})\s*(?:[-—–:]\s*)?(.*)$/.exec(s);
  if (!m) throw new Error(`Key point "${s}" should look like "01:23 what happens"`);
  return { at: m[1]!, note: m[2]!.trim() };
}

const collect = (v: string, prev: string[] = []) => [...prev, v];

function printIssues(issues: PackageIssue[]) {
  const icon = { error: 'ERROR  ', warning: 'warning', info: 'note   ' } as const;
  for (const i of issues) console.log(`  ${icon[i.severity]}  ${i.message}`);
}

async function expandInputs(paths: string[], skip: string): Promise<string[]> {
  const out: string[] = [];
  for (const p of paths) {
    const abs = resolve(p);
    if (abs === skip || abs.startsWith(`${skip}/`)) continue;
    if (await fs.isDirectory(abs)) {
      const names = (await fs.list(abs)).filter((n) => !n.startsWith('.'));
      out.push(...(await expandInputs(names.map((n) => join(abs, n)), skip)));
    } else out.push(abs);
  }
  return out;
}

async function captureDate(path: string, timeZone: string): Promise<Date> {
  if (/\.jpe?g$/i.test(path)) {
    const fh = await openFile(path, 'r');
    try {
      const head = Buffer.alloc(256 * 1024);
      const { bytesRead } = await fh.read(head, 0, head.length, 0);
      const exif = readExifCaptureDate(new Uint8Array(head.buffer, head.byteOffset, bytesRead), timeZone);
      if (exif) return exif;
    } finally {
      await fh.close();
    }
  }
  return (await stat(path)).mtime;
}

export function buildProgram(): Command {
  const program = new Command('rtb')
    .description('RT Buddy: collect evidence, make it tamper-evident, and prepare a BC RTB evidence package. Not legal advice.')
    .version(VERSION)
    .option('-C, --case <folder>', 'case folder (default: $RTB_CASE or the current folder)')
    .option('--rules <file>', 'use a different RTB rules file (JSON)')
    .showHelpAfterError();

  // --- case -----------------------------------------------------------------
  const caseCmd = program.command('case').description('create or inspect a case');

  caseCmd
    .command('new <title>')
    .description('create a new case folder')
    .option('-d, --dir <folder>', 'where to create it (default: ./<title>)')
    .option('--file-number <number>', 'RTB file number (stored encrypted)')
    .option('--access-code <code>', 'RTB dispute access code (stored encrypted)')
    .option('--time-zone <tz>', 'IANA time zone for dates', 'America/Vancouver')
    .action(async (title: string, opts, cmd: Command) => {
      const dir = resolve(opts.dir ?? (cmd.optsWithGlobals() as GlobalOpts).case ?? caseFolderName(title));
      const passphrase = await getPassphrase({ confirm: true, reason: 'Choose a passphrase for this case' });
      const m = await createCase(fs, dir, { title, timeZone: opts.timeZone, rtbFileNumber: opts.fileNumber, disputeAccessCode: opts.accessCode, rules: await rulesFor(cmd) }, { passphrase });
      console.log(`Created case "${m.title}" in ${dir}`);
      console.log(`Signing address for this case: ${m.signer.address}`);
      console.log('Keep the passphrase safe: it protects the RTB details and the signing key. It cannot be recovered.');
      console.log(`Next: rtb -C ${JSON.stringify(dir)} add <photos or folder>`);
    });

  caseCmd
    .command('show')
    .description('summary of the case')
    .action(async (_o, cmd: Command) => {
      const dir = await requireCase(cmd);
      const m = await loadCase(fs, dir);
      const stamps = m.items.map(itemStampStatus);
      console.log(`${m.title}\n  folder:   ${dir}\n  case id:  ${m.id}\n  signer:   ${m.signer.address}\n  rules:    ${m.rules.id} ${m.rules.version}\n  items:    ${m.items.length} (${stamps.filter((s) => s === 'confirmed').length} confirmed in Bitcoin, ${stamps.filter((s) => s === 'pending').length} pending, ${stamps.filter((s) => s === 'unstamped').length} not stamped)\n  RTB details saved: ${m.hasRtbDetails ? 'yes (encrypted)' : 'no'}`);
    });

  caseCmd
    .command('rtb-details')
    .description('set or show the RTB file number and dispute access code (stored encrypted)')
    .option('--file-number <number>', 'RTB file number ("" to clear)')
    .option('--access-code <code>', 'dispute access code ("" to clear)')
    .option('--show', 'print the saved values')
    .action(async (opts, cmd: Command) => {
      const dir = await requireCase(cmd);
      const passphrase = await getPassphrase();
      let s: CaseSecrets;
      if (opts.fileNumber !== undefined || opts.accessCode !== undefined) {
        s = await updateRtbDetails(fs, dir, { passphrase }, { rtbFileNumber: opts.fileNumber, disputeAccessCode: opts.accessCode });
        console.log('Saved.');
      } else s = await unlockCase(fs, dir, { passphrase });
      if (opts.show) console.log(`RTB file number: ${s.rtbFileNumber ?? '(none)'}\nDispute access code: ${s.disputeAccessCode ?? '(none)'}`);
    });

  caseCmd
    .command('backup <zip>')
    .description('write a portable backup (open format; secrets sealed with a backup passphrase) to move a case to the phone or cloud storage')
    .action(async (zip: string, _o, cmd: Command) => {
      const dir = await requireCase(cmd);
      const passphrase = await getPassphrase();
      const backupPass = process.env.RTB_BACKUP_PASSPHRASE ?? (await getPassphrase({ confirm: true, reason: 'Passphrase for the backup' }));
      await writeCaseBackup(fs, dir, { passphrase }, { fs, path: resolve(zip) }, backupPass, { folderName: basename(dir) });
      console.log(`Backup written to ${resolve(zip)} (${formatBytes((await stat(resolve(zip))).size)}).`);
      console.log('It contains your evidence unencrypted (only the RTB details and signing key are sealed). Store it somewhere you trust.');
    });

  caseCmd
    .command('import <zip>')
    .description('restore a case backup made by the app or "rtb case backup"')
    .option('-d, --dir <folder>', 'where to put the case (default: ./<name of the case>)')
    .action(async (zip: string, opts, cmd: Command) => {
      const backupPass = process.env.RTB_BACKUP_PASSPHRASE ?? (await getPassphrase({ reason: 'Backup passphrase' }));
      const passphrase = await getPassphrase({ confirm: !process.env.RTB_PASSPHRASE, reason: 'Choose a passphrase for this case on this computer' });
      const target = resolve(opts.dir ?? (cmd.optsWithGlobals() as GlobalOpts).case ?? basename(zip).replace(/\.zip$/i, ''));
      const m = await importCaseBackup(fs.readStream(resolve(zip)), fs, target, backupPass, { passphrase });
      const ok = (await verifyCase(fs, target)).every((r) => r.ok);
      console.log(`Restored "${m.title}" (${m.items.length} items) to ${target}. Verification: ${ok ? 'all files check out' : 'PROBLEMS — run rtb verify'}.`);
    });

  // --- evidence ---------------------------------------------------------------
  program
    .command('add <paths...>')
    .description('add files or folders as evidence: copies, fingerprints and signs each one')
    .option('-t, --title <text>', 'short title (default: from the file name)')
    .option('--description <text>', 'what the evidence shows')
    .option('--significance <text>', 'why it matters to your case')
    .option('--captured-at <date>', 'when it was captured (default: photo EXIF date, else file date)')
    .addOption(new Option('--kind <kind>', 'type of evidence').choices(['photo', 'video', 'audio', 'document', 'screenshot', 'note']))
    .option('-k, --key-point <"MM:SS note">', 'time code for audio/video (repeatable)', collect)
    .action(async (paths: string[], opts, cmd: Command) => {
      const dir = await requireCase(cmd);
      const m = await loadCase(fs, dir);
      const files = await expandInputs(paths, dir);
      if (!files.length) throw new Error('No files found.');
      const secrets = await secretsFor(dir);
      for (const file of files) {
        const capturedAt = opts.capturedAt ? new Date(opts.capturedAt) : await captureDate(file, m.timeZone);
        const item = await addEvidence(
          fs,
          dir,
          {
            source: fs.readStream(file),
            originalName: basename(file),
            ...(opts.kind ? { kind: opts.kind } : {}),
            ...(opts.title ? { title: files.length > 1 ? `${opts.title} ${files.indexOf(file) + 1}` : opts.title } : {}),
            ...(opts.description ? { description: opts.description } : {}),
            ...(opts.significance ? { significance: opts.significance } : {}),
            capturedAt,
            keyPoints: ((opts.keyPoint as string[] | undefined) ?? []).map(parseKeyPoint),
          },
          secrets,
        );
        console.log(`#${item.seq}  ${item.title}  (${item.kind}, ${formatBytes(item.original.size)}, captured ${localDate(item.capturedAt, m.timeZone)})  sha256 ${item.original.sha256.slice(0, 16)}…  signed`);
      }
      console.log(`\nAdded ${files.length} item(s). They are signed but not yet timestamped: run "rtb stamp" when online.`);
      if (files.some((f) => guessKind(f) === 'link')) console.log('Note: web links are not accepted by the RTB. Save the page as a PDF or screenshot instead.');
    });

  program
    .command('note <title>')
    .description('add a written note (for example, notes of a phone call) as evidence')
    .option('--text <text>', 'the note text')
    .option('--file <path>', 'read the note text from a file')
    .option('--significance <text>', 'why it matters')
    .option('--captured-at <date>', 'when it happened (default: now)')
    .action(async (title: string, opts, cmd: Command) => {
      const dir = await requireCase(cmd);
      const text = opts.file ? await readFile(opts.file, 'utf8') : opts.text;
      if (!text?.trim()) throw new Error('Give the note with --text or --file.');
      const item = await addNote(fs, dir, { title, text, ...(opts.significance ? { significance: opts.significance } : {}), ...(opts.capturedAt ? { capturedAt: opts.capturedAt } : {}) }, await secretsFor(dir));
      console.log(`#${item.seq}  ${item.title}  (note) signed`);
    });

  program
    .command('list')
    .description('list evidence items')
    .option('--json', 'machine-readable output')
    .action(async (opts, cmd: Command) => {
      const dir = await requireCase(cmd);
      const m = await loadCase(fs, dir);
      const items = [...m.items].sort((a, b) => a.seq - b.seq);
      if (opts.json) return console.log(JSON.stringify(items, null, 2));
      if (!items.length) return console.log('No evidence yet. Add some with "rtb add <files>".');
      for (const i of items) {
        const flags = [!i.description && 'needs description', !i.significance && 'needs significance', attestationIsStale(i) && 'edited since signed'].filter(Boolean);
        console.log(`#${String(i.seq).padEnd(3)} ${i.title}\n     ${i.kind}, ${formatBytes(i.original.size)}, captured ${localDate(i.capturedAt, m.timeZone)}, timestamp: ${itemStampStatus(i)}${flags.length ? `  [${flags.join(', ')}]` : ''}`);
      }
    });

  program
    .command('describe <item>')
    .description('set the title, description, significance or time codes of an item (by number or id)')
    .option('-t, --title <text>')
    .option('--description <text>')
    .option('--significance <text>')
    .addOption(new Option('--kind <kind>').choices(['photo', 'video', 'audio', 'document', 'screenshot', 'note']))
    .option('-k, --key-point <"MM:SS note">', 'add a time code (repeatable)', collect)
    .option('--clear-key-points', 'remove existing time codes first')
    .action(async (ref: string, opts, cmd: Command) => {
      const dir = await requireCase(cmd);
      const current = findItem(await loadCase(fs, dir), ref);
      const added = ((opts.keyPoint as string[] | undefined) ?? []).map(parseKeyPoint);
      const item = await updateEvidence(fs, dir, ref, {
        ...(opts.title !== undefined ? { title: opts.title } : {}),
        ...(opts.description !== undefined ? { description: opts.description } : {}),
        ...(opts.significance !== undefined ? { significance: opts.significance } : {}),
        ...(opts.kind ? { kind: opts.kind } : {}),
        ...(added.length || opts.clearKeyPoints ? { keyPoints: [...(opts.clearKeyPoints ? [] : current.keyPoints), ...added] } : {}),
      });
      console.log(`#${item.seq} ${item.title}\n  description:  ${item.description || '-'}\n  significance: ${item.significance || '-'}\n  time codes:   ${item.keyPoints.map((k) => `${k.at} ${k.note}`).join('; ') || '-'}`);
      if (attestationIsStale(item)) console.log('  The signed record still has the earlier text. Run "rtb reattest" if you want it re-signed.');
    });

  program
    .command('reattest <item>')
    .description('sign a new record with the current title and description (keeps the old one)')
    .action(async (ref: string, _o, cmd: Command) => {
      const dir = await requireCase(cmd);
      const rec = await reattest(fs, dir, ref, await secretsFor(dir));
      console.log(`Signed ${rec.uid}. Run "rtb stamp" to timestamp it.`);
    });

  program
    .command('move <item> <position>')
    .description('change an item\'s evidence number; the rest are renumbered')
    .action(async (ref: string, pos: string, _o, cmd: Command) => {
      await moveEvidence(fs, await requireCase(cmd), ref, Number(pos));
      console.log('Renumbered.');
    });

  program
    .command('remove <item>')
    .description('take an item out of the case (its files are kept under removed/)')
    .action(async (ref: string, _o, cmd: Command) => {
      const item = await removeEvidence(fs, await requireCase(cmd), ref);
      console.log(`Removed "${item.title}". Remaining items were renumbered.`);
    });

  // --- proofs -------------------------------------------------------------------
  program
    .command('stamp')
    .description('timestamp signed records with OpenTimestamps (sends only SHA-256 fingerprints)')
    .option('--calendar <url>', 'calendar server to use (repeatable)', collect)
    .action(async (opts, cmd: Command) => {
      const dir = await requireCase(cmd);
      const cfg = otsConfig(cmd);
      console.log(`Sending SHA-256 fingerprints (never files) to: ${cfg.calendars.join(', ')}`);
      const r = await stampCase(fs, dir, nodeFetch, cfg);
      console.log(`Stamped ${r.stamped}; ${r.alreadyStamped} already stamped; ${r.failed.length} failed.`);
      for (const f of r.failed) console.log(`  failed: ${f.path}: ${f.error}`);
      if (r.stamped) console.log('Bitcoin confirmation usually takes a few hours. Then run "rtb upgrade".');
      if (r.failed.length) process.exitCode = 2;
    });

  program
    .command('upgrade')
    .description('fetch Bitcoin confirmations for pending timestamps')
    .option('--calendar <url>', 'calendar server to use (repeatable)', collect)
    .action(async (opts, cmd: Command) => {
      const dir = await requireCase(cmd);
      const r = await upgradeCase(fs, dir, nodeFetch, otsConfig(cmd));
      console.log(`Confirmed ${r.confirmed}; still pending ${r.stillPending}.`);
      for (const e of r.errors) console.log(`  ${e.path}: ${e.error}`);
    });

  program
    .command('verify')
    .description('re-check every file, signature and proof (offline)')
    .option('--json', 'machine-readable output')
    .action(async (opts, cmd: Command) => {
      const dir = await requireCase(cmd);
      const res = await verifyCase(fs, dir);
      if (opts.json) console.log(JSON.stringify(res, null, 2));
      else {
        for (const r of res) {
          const att = r.attestations[r.attestations.length - 1];
          const proof = att?.ots.bitcoin.length ? `Bitcoin block ${att.ots.bitcoin.map((b) => b.height).join(', ')}` : att?.ots.pending.length ? 'timestamp pending' : 'not timestamped';
          console.log(`${r.ok ? 'OK  ' : 'FAIL'} #${r.seq} ${r.title} — file unchanged: ${r.fileHashMatches}, signature: ${att?.signatureValid ?? false}, ${proof}`);
          for (const p of r.problems) console.log(`       ${p}`);
        }
        console.log('\nBitcoin block contents are not checked offline. To check them, run "ots verify" on the exported .ots files (see the verification appendix).');
      }
      if (res.some((r) => !r.ok)) process.exitCode = 1;
    });

  program
    .command('check')
    .description('check the case against the RTB evidence rules before exporting')
    .option('--json', 'machine-readable output')
    .action(async (opts, cmd: Command) => {
      const dir = await requireCase(cmd);
      const m = await loadCase(fs, dir);
      const issues = checkPackage(m, await rulesFor(cmd));
      if (opts.json) return console.log(JSON.stringify(issues, null, 2));
      if (!issues.length) console.log('No problems found.');
      else printIssues(issues);
      if (hasErrors(issues)) process.exitCode = 1;
    });

  program
    .command('fit [items...]')
    .description('make upload-sized copies of oversized items with ffmpeg (originals are kept)')
    .action(async (refs: string[], _o, cmd: Command) => {
      const dir = await requireCase(cmd);
      if (!(await haveFfmpeg())) throw new Error('ffmpeg and ffprobe are needed for this. Install them and try again.');
      const rules = await rulesFor(cmd);
      const m = await loadCase(fs, dir);
      const targets = refs.length ? refs.map((r) => findItem(m, r)) : m.items.filter((i) => checkPackage({ ...m, items: [i] }, rules).some((x) => x.code === 'too-large'));
      if (!targets.length) return console.log('Every item is within the RTB upload limits.');
      const secrets = await secretsFor(dir);
      for (const item of targets) {
        const r = await fitItem(dir, item, rules, secrets);
        console.log(`#${item.seq} ${item.title}: ${r.action} — ${r.detail}`);
      }
      console.log('Run "rtb stamp" to timestamp the new copies.');
    });

  program
    .command('export')
    .description('write the evidence package folder (and optionally a zip) for USB or upload')
    .option('-o, --out <folder>', 'output folder (default: ./RTB-Evidence-<file number>-<date>)')
    .option('--zip', 'also write a .zip next to the folder')
    .option('--allow-issues', 'export even if the RTB checks find problems')
    .action(async (opts, cmd: Command) => {
      const dir = await requireCase(cmd);
      const m = await loadCase(fs, dir);
      const secrets = await secretsFor(dir);
      const now = new Date();
      const out = resolve(opts.out ?? packageFolderName(secrets.rtbFileNumber, now, m.timeZone));
      try {
        const res = await exportPackage(fs, dir, { outDir: out, secrets, rules: await rulesFor(cmd), generatedAt: now, allowErrors: Boolean(opts.allowIssues) });
        if (res.issues.length) {
          console.log('Checks:');
          printIssues(res.issues);
          console.log('');
        }
        console.log(`Package written to ${out} (${res.files.length} files).`);
        if (opts.zip) {
          const zip = `${out}.zip`;
          await zipDirectory(fs, out, zip, { rootName: basename(out), mtime: now });
          console.log(`Zip written to ${zip} (${formatBytes((await stat(zip)).size)}).`);
        }
        console.log('Upload the numbered files and the summary yourself through the RTB Dispute Access Site, and give the other party an identical copy.');
      } catch (e) {
        if (e instanceof PackageHasErrors) {
          console.log('The package is not ready:');
          printIssues(e.issues);
          console.log('\nFix these (see "rtb describe" and "rtb fit"), or use --allow-issues to export anyway.');
          process.exitCode = 1;
          return;
        }
        throw e;
      }
    });

  return program;
}

export async function main(argv: string[]): Promise<void> {
  try {
    await buildProgram().parseAsync(argv);
  } catch (e) {
    console.error(`rtb: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
}

void main(process.argv);
