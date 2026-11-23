import { zipEntries } from './backup';
import { formatTimecode, loadCase, parseTimecode } from './case';
import { utf8ToBytes } from './bytes';
import { type PackageIssue, type PlannedFile, checkPackage, planPackage } from './checks';
import { CHANNEL_LABEL, DIRECTION_LABEL, buildCorrespondenceLogDoc, serviceMethodLabel } from './correspondence';
import { type Doc, renderHtml, renderPdf } from './docs';
import { EVIDENCE_SCHEMA } from './eas';
import { type FileSystemPort, joinPath, writeText } from './fs';
import { hashingTee } from './hash';
import { defaultLetters, letterDate, letterTime } from './letters';
import type { AttestationRecord, CaseManifest, CaseSecrets } from './model';
import { localDate } from './naming';
import { defaultRules, type RtbRules } from './rules';
import { formatBytes } from './size';

export const PACKAGE_FORMAT = 'rt-buddy/package';
export const SUMMARY_BASENAME = '00-Digital-Evidence-Details-Summary';
export const APPENDIX_BASENAME = 'Verification-Appendix';
export const CORRESPONDENCE_LOG_BASENAME = '00-Correspondence-Log';

const KIND_LABEL: Record<string, string> = {
  photo: 'Photo',
  video: 'Video',
  audio: 'Audio recording',
  document: 'Document',
  screenshot: 'Screenshot',
  note: 'Written note',
  link: 'Web link',
  message: 'Message',
  call: 'Phone call record',
};

export interface PackageFileEntry {
  number: string;
  seq: number;
  fileName: string;
  sha256: string;
  size: number;
  kind: string;
  title: string;
  description: string;
  significance: string;
  capturedAt: string;
  keyPoints: { at: string; note: string }[];
  attestation: { file: string; uid: string; signer: string };
  ots: { file?: string; status: string; bitcoin?: { height: number; merkleRoot: string }[] };
  derivedFrom?: { sha256: string; reason: string; tool: string; part?: number; partCount?: number; originalAttestation?: { file: string; uid: string } };
  /** Present when the file is correspondence with the landlord. */
  correspondence?: { direction: string; channel: string; at: string; status: string; serviceMethod?: string; deemedReceivedAt?: string; template?: { id: string; version: string } };
}

export interface PackageManifest {
  format: typeof PACKAGE_FORMAT;
  formatVersion: 1;
  generatedAt: string;
  generator: string;
  rules: { id: string; version: string };
  caseId: string;
  rtbFileNumber: string | null;
  signer: CaseManifest['signer'];
  files: PackageFileEntry[];
}

function latest(atts: AttestationRecord[]): AttestationRecord | undefined {
  return atts[atts.length - 1];
}

function stampLabel(ots: PackageFileEntry['ots']): string {
  if (ots.status === 'confirmed' && ots.bitcoin?.length) {
    const h = Math.min(...ots.bitcoin.map((b) => b.height));
    return `Anchored in Bitcoin block ${h}`;
  }
  if (ots.status === 'pending') return 'Submitted to OpenTimestamps; Bitcoin confirmation pending';
  return 'Not timestamped';
}

/**
 * Time codes for one planned file. For a part of a split recording, keep only
 * the key points inside that part and give times relative to the part, with
 * the time in the full recording alongside.
 */
export function keyPointsFor(p: PlannedFile): { at: string; note: string }[] {
  const src = p.source as { reason?: string; startSeconds?: number; durationSeconds?: number };
  if (src.reason !== 'split' || src.startSeconds === undefined) return p.item.keyPoints;
  const start = src.startSeconds;
  const end = src.durationSeconds !== undefined ? start + src.durationSeconds : Infinity;
  return p.item.keyPoints
    .filter((k) => parseTimecode(k.at) >= start && parseTimecode(k.at) < end)
    .map((k) => ({ at: formatTimecode(parseTimecode(k.at) - start), note: `${k.note} (at ${k.at} in the full recording)` }));
}

function itemNumber(p: PlannedFile): string {
  return p.part ? `${p.item.seq} (part ${p.part.part} of ${p.part.of})` : String(p.item.seq);
}

export function buildSummaryDoc(manifest: CaseManifest, files: PackageFileEntry[], rules: RtbRules, opts: { rtbFileNumber?: string | undefined; generatedAt: Date }): Doc {
  const form = rules.package.summaryForm;
  const blocks: Doc['blocks'] = [
    { type: 'h1', text: `${form.title} — summary` },
    {
      type: 'p',
      text: `A list of the digital evidence files in this package, with what each one shows and why it matters. It follows the layout of Form ${form.id} (${form.title}). It is not the official form: if the Residential Tenancy Branch asks for Form ${form.id}, copy these details onto it. Forms: ${rules.links.rtbForms}`,
    },
    {
      type: 'kv',
      rows: [
        ['RTB file number', opts.rtbFileNumber || '(not recorded)'],
        ['Prepared', localDate(opts.generatedAt.toISOString(), manifest.timeZone)],
        ['Number of files', String(files.length)],
        ['Evidence rules used', `${rules.authority}, version ${rules.version}`],
      ],
    },
    { type: 'h2', text: 'Evidence files' },
  ];
  for (const f of files) {
    const rows: [string, string][] = [
      ['File name', f.fileName],
      ['Type', KIND_LABEL[f.kind] ?? f.kind],
      ['Date captured', localDate(f.capturedAt, manifest.timeZone)],
      ['Description', f.description || '(missing)'],
      ['Significance', f.significance || '(missing)'],
    ];
    if (f.keyPoints.length) rows.push(['Time codes', f.keyPoints.map((k) => `${k.at} — ${k.note}`).join('\n')]);
    if (f.derivedFrom) rows.push(['Note', `${f.derivedFrom.reason === 'split' ? 'One part of a longer recording' : 'Compressed copy of the original'}, made to fit the RTB upload limit. The original is kept unchanged.`]);
    rows.push(['Size', formatBytes(f.size)]);
    rows.push(['SHA-256', f.sha256]);
    rows.push(['Timestamp', stampLabel(f.ots)]);
    blocks.push({ type: 'entry', title: `Evidence ${f.number}: ${f.title}`, rows });
  }
  blocks.push({
    type: 'note',
    text: `Prepared with RT Buddy, free software that helps tenants organise evidence. It does not give legal advice. For information about RTB evidence rules see ${rules.links.rtbEvidence}. For free tenant help in BC, contact the Tenant Resource & Advisory Centre (TRAC): ${rules.links.trac}`,
  });
  return { title: `${form.title} — summary`, blocks };
}

export function buildAppendixDoc(manifest: CaseManifest, files: PackageFileEntry[], rules: RtbRules, generatedAt: Date): Doc {
  const blocks: Doc['blocks'] = [
    { type: 'h1', text: 'How to check these evidence files' },
    {
      type: 'p',
      text: 'Each evidence file in this package comes with three pieces of proof. Anyone can check them with free tools; you do not need RT Buddy.',
    },
    {
      type: 'list',
      ordered: true,
      items: [
        'A SHA-256 fingerprint. Changing even one pixel or one second of a file changes its fingerprint completely.',
        'A signed record (an Ethereum Attestation Service "offchain attestation"). It states the fingerprint, the capture time and a description, signed with a key created for this case only. It was never published or put on any blockchain.',
        'An OpenTimestamps proof. It links the signed record to a Bitcoin block, which shows the record — and so the file — existed no later than that block was mined.',
      ],
    },
    { type: 'h2', text: '1. Check that a file is unchanged' },
    { type: 'p', text: 'Compute the SHA-256 fingerprint of a file and compare it with the list below (or with SHA256SUMS). On Linux, in the package folder:' },
    { type: 'code', text: 'sha256sum -c SHA256SUMS' },
    { type: 'p', text: 'On macOS: `shasum -a 256 <file name>`. On Windows (PowerShell): `Get-FileHash <file name> -Algorithm SHA256`, or in Command Prompt: `certutil -hashfile <file name> SHA256`.' },
    { type: 'h2', text: '2. Check the signed record' },
    {
      type: 'p',
      text: `Each "<file name>.eas.json" file in the verification folder is a standard EAS offchain attestation. It was signed by the address ${manifest.signer.address}, using the schema "${EVIDENCE_SCHEMA}". To check every signature and compare it with the evidence files, install Node.js (https://nodejs.org), then in the verification folder run:`,
    },
    { type: 'code', text: 'npm install @ethereum-attestation-service/eas-sdk@2.10.0 ethers@6.17.0\nnode verify-eas.mjs' },
    { type: 'p', text: 'The script prints, for each file, whether the signature is valid, who signed it, and whether the signed fingerprint matches the file.' },
    { type: 'h2', text: '3. Check the timestamp' },
    {
      type: 'p',
      text: 'Each "<file name>.eas.json.ots" file is an OpenTimestamps proof for the signed record next to it. With the official client (https://opentimestamps.org, `pip install opentimestamps-client`), in the verification folder run:',
    },
    { type: 'code', text: 'ots info <file name>.eas.json.ots\nots verify <file name>.eas.json.ots' },
    {
      type: 'p',
      text: '`ots verify` checks the proof against a Bitcoin node. Without one, the web verifier at https://opentimestamps.org works in the browser: drop in the .ots file and then the matching .eas.json file. A proof marked "pending" has been accepted by OpenTimestamps calendar servers but was not yet in a Bitcoin block when this package was made.',
    },
    { type: 'h2', text: 'What the proofs show, and what they do not' },
    {
      type: 'list',
      items: [
        'They show that each file is identical to the one that was signed and timestamped, and that it existed no later than the Bitcoin block time.',
        'They do not show who took a photo or recording, or that the capture time typed or recorded on the device is correct. The signer is a key created for this case, not a verified identity.',
        'Compressed or split copies have their own signed record, which refers to the signed record of the original file. The original is kept unchanged and can be produced if asked.',
      ],
    },
    { type: 'h2', text: 'Files in this package' },
  ];
  for (const f of files) {
    const rows: [string, string][] = [
      ['SHA-256', f.sha256],
      ['Signed record', `verification/${f.attestation.file}`],
      ['Attestation UID', f.attestation.uid],
      ['Timestamp proof', f.ots.file ? `verification/${f.ots.file}` : '(none yet)'],
      ['Timestamp status', stampLabel(f.ots)],
    ];
    for (const b of f.ots.bitcoin ?? []) rows.push([`Bitcoin block ${b.height}`, `merkle root ${b.merkleRoot}`]);
    if (f.derivedFrom) {
      rows.push(['Derived from', `${f.derivedFrom.reason} copy of SHA-256 ${f.derivedFrom.sha256} (${f.derivedFrom.tool})`]);
      if (f.derivedFrom.originalAttestation) rows.push(['Original signed record', `verification/${f.derivedFrom.originalAttestation.file}`]);
    }
    blocks.push({ type: 'entry', title: `Evidence ${f.number}: ${f.fileName}`, rows });
  }
  blocks.push({ type: 'note', text: `Generated ${generatedAt.toISOString()} by RT Buddy. Package format: ${PACKAGE_FORMAT} v1 (see verification/manifest.json).` });
  return { title: 'Verification appendix', blocks };
}

/** Standalone checker shipped inside every package. Uses only the official EAS SDK and Node built-ins. */
export const VERIFY_EAS_SCRIPT = `#!/usr/bin/env node
// Checks the signed records (EAS offchain attestations) in an RT Buddy evidence package.
// You do not need RT Buddy. In this "verification" folder, run once:
//   npm install @ethereum-attestation-service/eas-sdk@2.10.0 ethers@6.17.0
// then:
//   node verify-eas.mjs
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Load the SDK's CommonJS build (its ESM build does not load in plain Node).
const require = createRequire(import.meta.url);
const { EAS, Offchain, OffchainAttestationVersion, SchemaEncoder, SchemaRegistry } = require('@ethereum-attestation-service/eas-sdk');
const { ZeroAddress, getAddress } = require('ethers');

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));

function sha256File(path) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(path).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

let failures = 0;
for (const f of manifest.files) {
  const pkg = JSON.parse(readFileSync(join(here, f.attestation.file), 'utf8'));
  const sig = pkg.sig;
  const offchain = new Offchain(
    { address: sig.domain.verifyingContract, version: sig.domain.version, chainId: BigInt(sig.domain.chainId) },
    OffchainAttestationVersion.Version2,
    new EAS(sig.domain.verifyingContract),
  );
  sig.message.time = BigInt(sig.message.time);
  sig.message.expirationTime = BigInt(sig.message.expirationTime);
  let signatureOk = false;
  try { signatureOk = offchain.verifyOffchainAttestationSignature(pkg.signer, sig); } catch (e) { signatureOk = false; }
  const schemaOk = SchemaRegistry.getSchemaUID(pkg.schema, ZeroAddress, false) === sig.message.schema;
  const data = new SchemaEncoder(pkg.schema).decodeData(sig.message.data);
  const field = (name) => data.find((d) => d.name === name).value.value;
  const signedHash = String(field('fileHash')).slice(2).toLowerCase();
  const actualHash = await sha256File(join(here, '..', f.fileName));
  const signerOk = getAddress(pkg.signer) === getAddress(manifest.signer.address);
  const ok = signatureOk && schemaOk && signerOk && signedHash === actualHash;
  if (!ok) failures++;
  console.log(\`\${ok ? 'OK  ' : 'FAIL'}  \${f.fileName}\`);
  console.log(\`      signature valid: \${signatureOk}, schema matches: \${schemaOk}, signer: \${pkg.signer}\${signerOk ? '' : ' (NOT the case signer)'}\`);
  console.log(\`      signed SHA-256:  \${signedHash}\`);
  console.log(\`      file SHA-256:    \${actualHash}\${signedHash === actualHash ? '' : '  <-- does not match'}\`);
  console.log(\`      captured: \${new Date(Number(field('capturedAt')) * 1000).toISOString()}, signed: \${new Date(Number(sig.message.time) * 1000).toISOString()}\`);
  console.log(\`      description: \${field('description')}\`);
}
console.log(failures === 0 ? \`\\nAll \${manifest.files.length} signed records check out.\` : \`\\n\${failures} file(s) failed.\`);
process.exit(failures === 0 ? 0 : 1);
`;

function readmeText(manifest: CaseManifest, files: PackageFileEntry[], rules: RtbRules, rtbFileNumber: string | undefined, generatedAt: Date): string {
  const lines = [
    'RT BUDDY EVIDENCE PACKAGE',
    '=========================',
    '',
    `RTB file number: ${rtbFileNumber || '(not recorded)'}`,
    `Prepared: ${localDate(generatedAt.toISOString(), manifest.timeZone)}`,
    '',
    'WHAT IS IN THIS FOLDER',
    `- ${files.length} numbered evidence file(s), named "number-description-date".`,
    `- ${SUMMARY_BASENAME}.pdf (and .html): what each file shows and why it matters.`,
    ...(files.some((f) => f.correspondence) ? [`- ${CORRESPONDENCE_LOG_BASENAME}.pdf (and .html): every message, letter and call with the landlord, in date order.`] : []),
    '- verification/: fingerprints, signed records and timestamp proofs, with',
    `  ${APPENDIX_BASENAME}.pdf explaining how anyone can check them.`,
    '',
    'WHAT TO DO WITH IT',
    '1. Upload the numbered evidence files and the summary to the RTB yourself,',
    `   through the Dispute Access Site: ${rules.links.disputeAccessSite}`,
    '   RT Buddy never logs in to the RTB or submits anything for you.',
    '2. Give the other party an identical copy of what you submit (for example,',
    '   this whole folder on a USB stick), following the RTB rules on serving',
    `   evidence: ${rules.links.rtbEvidence}`,
    '',
    'RT Buddy helps you follow the procedure. It is not legal advice. For free help',
    `contact the Tenant Resource & Advisory Centre (TRAC): ${rules.links.trac}`,
    '',
    'FILES',
    ...files.map((f) => `${f.number.padEnd(16)} ${f.fileName}`),
    '',
  ];
  return lines.join('\r\n');
}

async function* single(b: Uint8Array) {
  yield b;
}

export interface ExportOptions {
  /** Folder to create. Must not exist yet (or be empty). */
  outDir: string;
  /** Where to write; defaults to the case's file system. The app passes the plain cache dir here while the case lives in the encrypted vault. */
  outFs?: FileSystemPort;
  secrets?: Pick<CaseSecrets, 'rtbFileNumber'>;
  rules?: RtbRules;
  generatedAt?: Date;
  /** Export even if checkPackage reports errors. */
  allowErrors?: boolean;
}

export interface ExportResult {
  dir: string;
  files: string[];
  issues: PackageIssue[];
  manifest: PackageManifest;
}

export class PackageHasErrors extends Error {
  constructor(readonly issues: PackageIssue[]) {
    super(`The package has ${issues.filter((i) => i.severity === 'error').length} problem(s) to fix first.`);
    this.name = 'PackageHasErrors';
  }
}

/**
 * Write a ready-to-copy evidence package (for a USB stick or the share sheet).
 * Secrets are never written; only the RTB file number appears, on the summary.
 */
export async function exportPackage(fs: FileSystemPort, root: string, opts: ExportOptions): Promise<ExportResult> {
  const out = opts.outFs ?? fs;
  const rules = opts.rules ?? defaultRules;
  const generatedAt = opts.generatedAt ?? new Date();
  const manifest = await loadCase(fs, root);
  const issues = checkPackage(manifest, rules, { hasRtbFileNumber: Boolean(opts.secrets?.rtbFileNumber) });
  if (!opts.allowErrors && issues.some((i) => i.severity === 'error')) throw new PackageHasErrors(issues);
  if ((await out.exists(opts.outDir)) && (await out.list(opts.outDir)).length > 0) throw new Error(`${opts.outDir} already exists and is not empty`);
  await out.mkdirp(joinPath(opts.outDir, 'verification'));

  const written: string[] = [];
  const sums: string[] = [];
  const entries: PackageFileEntry[] = [];
  const plan = planPackage(manifest, rules);
  const write = async (rel: string, data: Uint8Array | string, sum = false) => {
    const bytes = typeof data === 'string' ? utf8ToBytes(data) : data;
    const tee = hashingTee(single(bytes));
    await out.writeStream(joinPath(opts.outDir, rel), tee.stream);
    if (sum) sums.push(`${tee.result().hex}  ${rel}`);
    written.push(rel);
  };
  const copyIn = async (fromRel: string, toRel: string, sum = false): Promise<string> => {
    const dest = joinPath(opts.outDir, toRel);
    let hex: string;
    if (out.sha256) {
      // Hash the written copy natively (fast on phones) instead of in JavaScript.
      await out.writeStream(dest, fs.readStream(joinPath(root, fromRel)));
      hex = (await out.sha256(dest)).toLowerCase();
    } else {
      const tee = hashingTee(fs.readStream(joinPath(root, fromRel)));
      await out.writeStream(dest, tee.stream);
      hex = tee.result().hex;
    }
    written.push(toRel);
    if (sum) sums.push(`${hex}  ${toRel}`);
    return hex;
  };

  for (const p of plan) {
    const atts = 'attestations' in p.source && p.derived ? p.source.attestations : p.item.attestations;
    const att = latest(atts);
    if (!att) throw new Error(`Item ${p.item.seq} has no attestation`);
    const hex = await copyIn(p.source.path, p.fileName, true);
    if (hex !== p.source.sha256) throw new Error(`Item ${p.item.seq}: file changed since it was added (hash mismatch). Run verify.`);
    const attFile = `${p.fileName}.eas.json`;
    await copyIn(att.path, `verification/${attFile}`);
    let otsFile: string | undefined;
    if (att.ots.path) {
      otsFile = `${attFile}.ots`;
      await copyIn(att.ots.path, `verification/${otsFile}`);
    }
    let derivedFrom: PackageFileEntry['derivedFrom'];
    if (p.derived && 'reason' in p.source) {
      const orig = latest(p.item.attestations);
      let originalAttestation: { file: string; uid: string } | undefined;
      if (orig) {
        const f = `${p.fileName}.original.eas.json`;
        await copyIn(orig.path, `verification/${f}`);
        if (orig.ots.path) await copyIn(orig.ots.path, `verification/${f}.ots`);
        originalAttestation = { file: f, uid: orig.uid };
      }
      derivedFrom = {
        sha256: p.source.fromSha256,
        reason: p.source.reason,
        tool: p.source.tool,
        ...(p.source.part ? { part: p.source.part, partCount: p.source.partCount ?? 1 } : {}),
        ...(originalAttestation ? { originalAttestation } : {}),
      };
    }
    entries.push({
      number: itemNumber(p),
      seq: p.item.seq,
      fileName: p.fileName,
      sha256: p.source.sha256,
      size: p.source.size,
      kind: p.item.kind,
      title: p.item.title,
      description: p.item.description,
      significance: p.item.significance,
      capturedAt: p.item.capturedAt,
      keyPoints: keyPointsFor(p),
      attestation: { file: attFile, uid: att.uid, signer: manifest.signer.address },
      ots: { ...(otsFile ? { file: otsFile } : {}), status: att.ots.status, ...(att.ots.bitcoin ? { bitcoin: att.ots.bitcoin } : {}) },
      ...(derivedFrom ? { derivedFrom } : {}),
      ...(p.item.correspondence
        ? {
            correspondence: {
              direction: p.item.correspondence.direction,
              channel: p.item.correspondence.channel,
              at: p.item.correspondence.at,
              status: p.item.correspondence.status,
              ...(p.item.correspondence.serviceMethod ? { serviceMethod: p.item.correspondence.serviceMethod } : {}),
              ...(p.item.correspondence.deemedReceivedAt ? { deemedReceivedAt: p.item.correspondence.deemedReceivedAt } : {}),
              ...(p.item.correspondence.template ? { template: p.item.correspondence.template } : {}),
            },
          }
        : {}),
    });
  }

  const pkgManifest: PackageManifest = {
    format: PACKAGE_FORMAT,
    formatVersion: 1,
    generatedAt: generatedAt.toISOString(),
    generator: 'RT Buddy',
    rules: { id: rules.id, version: rules.version },
    caseId: manifest.id,
    rtbFileNumber: opts.secrets?.rtbFileNumber ?? null,
    signer: manifest.signer,
    files: entries,
  };

  const summary = buildSummaryDoc(manifest, entries, rules, { rtbFileNumber: opts.secrets?.rtbFileNumber, generatedAt });
  await write(`${SUMMARY_BASENAME}.pdf`, await renderPdf(summary, { createdAt: generatedAt }), true);
  await write(`${SUMMARY_BASENAME}.html`, renderHtml(summary), true);
  const log = entries.filter((e) => e.correspondence && !(e.derivedFrom?.part && e.derivedFrom.part > 1));
  if (log.length) {
    const tz = manifest.timeZone;
    const when = (iso: string) => `${letterDate(iso, tz)}, ${letterTime(iso, tz)}`;
    const rows = [...log]
      .sort((a, b) => a.correspondence!.at.localeCompare(b.correspondence!.at))
      .map((e) => {
        const c = e.correspondence!;
        const service = c.serviceMethod ? `${serviceMethodLabel(c.serviceMethod, rules)}${c.deemedReceivedAt ? `; deemed received ${letterDate(c.deemedReceivedAt, tz)}` : ''}` : undefined;
        return {
          at: when(c.at),
          direction: DIRECTION_LABEL[c.direction as keyof typeof DIRECTION_LABEL] ?? c.direction,
          channel: CHANNEL_LABEL[c.channel as keyof typeof CHANNEL_LABEL] ?? c.channel,
          summary: [e.title, e.description].filter(Boolean).join(' — '),
          evidence: `Evidence ${e.seq}: ${e.fileName}`,
          ...(service ? { service } : {}),
        };
      });
    const usedTrac = log.some((e) => e.correspondence!.template && defaultLetters.templates.find((t) => t.id === e.correspondence!.template!.id)?.source.org === 'trac');
    const doc = buildCorrespondenceLogDoc(manifest, rows, { rtbFileNumber: opts.secrets?.rtbFileNumber, generatedAt, usedTrac, rules });
    await write(`${CORRESPONDENCE_LOG_BASENAME}.pdf`, await renderPdf(doc, { createdAt: generatedAt }), true);
    await write(`${CORRESPONDENCE_LOG_BASENAME}.html`, renderHtml(doc), true);
  }
  const appendix = buildAppendixDoc(manifest, entries, rules, generatedAt);
  await write(`verification/${APPENDIX_BASENAME}.pdf`, await renderPdf(appendix, { createdAt: generatedAt }));
  await write(`verification/${APPENDIX_BASENAME}.html`, renderHtml(appendix));
  await write('verification/verify-eas.mjs', VERIFY_EAS_SCRIPT);
  await write('verification/manifest.json', `${JSON.stringify(pkgManifest, null, 2)}\n`);
  await write('README.txt', readmeText(manifest, entries, rules, opts.secrets?.rtbFileNumber, generatedAt));
  await writeText(out, joinPath(opts.outDir, 'SHA256SUMS'), `${sums.join('\n')}\n`);
  written.push('SHA256SUMS');
  return { dir: opts.outDir, files: written.sort(), issues, manifest: pkgManifest };
}

/** Recursively list files under a directory, as paths relative to it. */
export async function listFilesRecursive(fs: FileSystemPort, dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  for (const name of await fs.list(dir)) {
    const full = joinPath(dir, name);
    if (await fs.isDirectory(full)) out.push(...(await listFilesRecursive(fs, full, `${prefix}${name}/`)));
    else out.push(`${prefix}${name}`);
  }
  return out.sort();
}

/**
 * Stream a folder into a zip without loading it into memory. Files are
 * stored, not compressed: photos and videos are already compressed, and
 * storing keeps the zip readable by every unzip tool.
 */
export async function zipDirectory(fs: FileSystemPort, dir: string, outPath: string, opts: { outFs?: FileSystemPort; rootName?: string; mtime?: Date } = {}): Promise<void> {
  const out = opts.outFs ?? fs;
  const files = await listFilesRecursive(fs, dir);
  const prefix = opts.rootName ? `${opts.rootName.replace(/\/+$/, '')}/` : '';
  const entries = files.map((rel) => ({ name: prefix + rel, open: () => fs.readStream(joinPath(dir, rel)) }));
  await out.writeStream(outPath, zipEntries(entries, opts.mtime));
}

export function packageFolderName(rtbFileNumber: string | undefined, when: Date, timeZone: string): string {
  return `RTB-Evidence-${rtbFileNumber ? `${rtbFileNumber.replace(/[^A-Za-z0-9]+/g, '')}-` : ''}${localDate(when.toISOString(), timeZone)}`;
}

