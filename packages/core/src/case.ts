import { bytesToHex, randomBytes, utf8ToBytes } from './bytes';
import { createSigningKey, newCaseId, signEvidence, signerInfo, verifyEvidenceAttestation } from './eas';
import { type FileSystemPort, joinPath, readJson, readText, writeJsonAtomic, writeText } from './fs';
import { hashingTee, sha256Bytes, sha256Stream } from './hash';
import {
  type AttestationRecord,
  CASE_FORMAT,
  CASE_FORMAT_VERSION,
  type CaseManifest,
  type CaseIssue,
  type CaseSecrets,
  type Correspondence,
  type DerivedFile,
  type EvidenceItem,
  type EvidenceKind,
  type KeyPoint,
  type OtsRecord,
  type TenancyDetails,
  extensionOf,
  guessKind,
  mediaTypeFor,
} from './model';
import { DEFAULT_OTS_CONFIG, DetachedTimestampFile, type HttpFetch, type OtsConfig, otsStamp, otsUpgrade, otsVerifyLocal } from './ots';
import { defaultRules, type RtbRules } from './rules';
import { type SealedEnvelope, type Unlock, openSecrets, sealSecrets } from './secrets';

export const MANIFEST_FILE = 'case.json';
export const SECRETS_FILE = 'secrets.enc.json';

const nowIso = () => new Date().toISOString();

function randomId(prefix: string): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  return prefix + Array.from(randomBytes(10), (b) => alphabet[b % alphabet.length]).join('');
}

/** Keep original file names readable but safe on every file system. */
export function safeFileName(name: string): string {
  const cleaned = name
    .normalize('NFKC')
    // Control characters are not allowed in file names on Windows.
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/^\.+/, '_')
    .trim();
  return (cleaned || 'file').slice(0, 120);
}

/** Like hashingTee, but for a hash computed elsewhere: only counts bytes. */
function countingTee(source: AsyncIterable<Uint8Array>, sha256: string) {
  if (!/^[0-9a-f]{64}$/i.test(sha256)) throw new Error('sha256 must be 64 hex characters');
  let size = 0;
  let done = false;
  async function* gen() {
    for await (const chunk of source) {
      size += chunk.length;
      yield chunk;
    }
    done = true;
  }
  return {
    stream: gen(),
    result: () => {
      if (!done) throw new Error('countingTee: stream not fully consumed');
      return { hex: sha256.toLowerCase(), size };
    },
  };
}

/** Text that goes into the signed attestation for an item. */
export function attestedText(item: Pick<EvidenceItem, 'title' | 'description'>): string {
  return [item.title.trim(), item.description.trim()].filter(Boolean).join(' — ');
}

function validateKeyPoints(points: KeyPoint[]): KeyPoint[] {
  for (const p of points) {
    if (!/^(\d{1,2}:)?\d{1,2}:\d{2}$/.test(p.at)) throw new Error(`Time code "${p.at}" must look like MM:SS or H:MM:SS`);
  }
  return points.map((p) => ({ at: p.at, note: p.note.trim() }));
}

export function parseTimecode(at: string): number {
  const parts = at.split(':').map(Number);
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

export function formatTimecode(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

// ---------------------------------------------------------------------------
// Case lifecycle

export interface CreateCaseOptions {
  title: string;
  timeZone?: string;
  rtbFileNumber?: string;
  disputeAccessCode?: string;
  rules?: RtbRules;
  /** Start the case from a problem (an issueTypes id such as "repair"), before any dispute. */
  issueType?: string;
  /** What is wrong, in the tenant's words. */
  issueDetail?: string;
  tenancy?: TenancyDetails;
}

function cleanTenancy(t: TenancyDetails | undefined): TenancyDetails | undefined {
  if (!t) return undefined;
  const out: TenancyDetails = {};
  for (const [k, v] of Object.entries(t) as [keyof TenancyDetails, unknown][]) {
    if (typeof v === 'string' && v.trim()) (out as Record<string, unknown>)[k] = v.trim();
    if (typeof v === 'boolean') (out as Record<string, unknown>)[k] = v;
  }
  return Object.keys(out).some((k) => k !== 'landlordEmailForService') ? out : undefined;
}

export function newIssue(type: string, at = nowIso(), detail?: string): CaseIssue {
  return { type, ...(detail?.trim() ? { detail: detail.trim() } : {}), startedAt: at, stage: 'capture', stageHistory: [{ stage: 'capture', at }], reminders: [] };
}

export async function createCase(fs: FileSystemPort, root: string, opts: CreateCaseOptions, unlock: Unlock): Promise<CaseManifest> {
  if (await fs.exists(joinPath(root, MANIFEST_FILE))) throw new Error(`A case already exists at ${root}`);
  const rules = opts.rules ?? defaultRules;
  const signingKey = createSigningKey();
  const secrets: CaseSecrets = {
    signingKey,
    ...(opts.rtbFileNumber ? { rtbFileNumber: opts.rtbFileNumber.trim() } : {}),
    ...(opts.disputeAccessCode ? { disputeAccessCode: opts.disputeAccessCode.trim() } : {}),
  };
  const tenancy = cleanTenancy(opts.tenancy);
  if (tenancy) secrets.tenancy = tenancy;
  const now = nowIso();
  const manifest: CaseManifest = {
    format: CASE_FORMAT,
    formatVersion: CASE_FORMAT_VERSION,
    id: newCaseId(),
    title: opts.title.trim() || 'Untitled case',
    createdAt: now,
    updatedAt: now,
    timeZone: opts.timeZone ?? 'America/Vancouver',
    rules: { id: rules.id, version: rules.version },
    signer: signerInfo(signingKey),
    hasRtbDetails: Boolean(secrets.rtbFileNumber || secrets.disputeAccessCode),
    ...(opts.issueType ? { issue: newIssue(opts.issueType, now, opts.issueDetail) } : {}),
    ...(tenancy ? { hasTenancyDetails: true } : {}),
    items: [],
  };
  await fs.mkdirp(root);
  await writeJsonAtomic(fs, joinPath(root, SECRETS_FILE), await sealSecrets(secrets, unlock));
  await writeJsonAtomic(fs, joinPath(root, MANIFEST_FILE), manifest);
  return manifest;
}

export async function isCaseFolder(fs: FileSystemPort, root: string): Promise<boolean> {
  return fs.exists(joinPath(root, MANIFEST_FILE));
}

export async function loadCase(fs: FileSystemPort, root: string): Promise<CaseManifest> {
  const path = joinPath(root, MANIFEST_FILE);
  if (!(await fs.exists(path))) throw new Error(`No case found at ${root} (missing ${MANIFEST_FILE})`);
  const m = await readJson<CaseManifest>(fs, path);
  if (m.format !== CASE_FORMAT) throw new Error(`${path} is not an RT Buddy case`);
  if (m.formatVersion > CASE_FORMAT_VERSION) throw new Error(`Case format ${m.formatVersion} is newer than this version of RT Buddy supports`);
  return m;
}

export async function saveCase(fs: FileSystemPort, root: string, manifest: CaseManifest): Promise<void> {
  manifest.updatedAt = nowIso();
  await writeJsonAtomic(fs, joinPath(root, MANIFEST_FILE), manifest);
}

export async function unlockCase(fs: FileSystemPort, root: string, unlock: Unlock): Promise<CaseSecrets> {
  const env = await readJson<SealedEnvelope>(fs, joinPath(root, SECRETS_FILE));
  return openSecrets<CaseSecrets>(env, unlock);
}

/** Change the RTB file number or access code. Pass an empty string to clear one. */
export async function updateRtbDetails(
  fs: FileSystemPort,
  root: string,
  unlock: Unlock,
  patch: { rtbFileNumber?: string; disputeAccessCode?: string },
): Promise<CaseSecrets> {
  const secrets = await unlockCase(fs, root, unlock);
  for (const k of ['rtbFileNumber', 'disputeAccessCode'] as const) {
    if (patch[k] === undefined) continue;
    const v = patch[k]!.trim();
    if (v) secrets[k] = v;
    else delete secrets[k];
  }
  await writeJsonAtomic(fs, joinPath(root, SECRETS_FILE), await sealSecrets(secrets, unlock));
  const m = await loadCase(fs, root);
  m.hasRtbDetails = Boolean(secrets.rtbFileNumber || secrets.disputeAccessCode);
  await saveCase(fs, root, m);
  return secrets;
}

/** Replace the tenancy details (names, addresses, contacts) used to fill in letters. */
export async function updateTenancy(fs: FileSystemPort, root: string, unlock: Unlock, tenancy: TenancyDetails): Promise<CaseSecrets> {
  const secrets = await unlockCase(fs, root, unlock);
  const clean = cleanTenancy(tenancy);
  if (clean) secrets.tenancy = clean;
  else delete secrets.tenancy;
  await writeJsonAtomic(fs, joinPath(root, SECRETS_FILE), await sealSecrets(secrets, unlock));
  const m = await loadCase(fs, root);
  if (clean) m.hasTenancyDetails = true;
  else delete m.hasTenancyDetails;
  await saveCase(fs, root, m);
  return secrets;
}

/** Re-encrypt secrets under a new passphrase or key. */
export async function rekeyCase(fs: FileSystemPort, root: string, from: Unlock, to: Unlock): Promise<void> {
  const secrets = await unlockCase(fs, root, from);
  await writeJsonAtomic(fs, joinPath(root, SECRETS_FILE), await sealSecrets(secrets, to));
}

// ---------------------------------------------------------------------------
// Evidence

export interface AddEvidenceInput {
  /** The file's bytes, read in chunks. */
  source: AsyncIterable<Uint8Array>;
  originalName: string;
  mediaType?: string;
  kind?: EvidenceKind;
  title?: string;
  description?: string;
  significance?: string;
  capturedAt?: Date | string;
  keyPoints?: KeyPoint[];
  sourceUrl?: string;
  /**
   * SHA-256 of the source, if the platform already computed it natively
   * (phones). The caller must make sure `source` yields exactly those bytes,
   * for example by hashing the file before and after reading it.
   */
  sha256?: string;
  correspondence?: Correspondence;
}

function defaultTitle(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Evidence';
}

async function attest(
  fs: FileSystemPort,
  root: string,
  manifest: CaseManifest,
  secrets: CaseSecrets,
  label: string,
  claim: { fileSha256: string; capturedAt: string; description: string },
  refUid?: string,
): Promise<AttestationRecord> {
  const signedAt = new Date();
  const signed = await signEvidence(
    secrets.signingKey,
    { fileSha256: claim.fileSha256, capturedAt: new Date(claim.capturedAt), caseId: manifest.id, description: claim.description },
    { signedAt, ...(refUid ? { refUid } : {}) },
  );
  const path = `attestations/${label}-${signed.uid.slice(2, 14)}.eas.json`;
  await writeText(fs, joinPath(root, path), signed.text);
  const bytes = await fs.readFile(joinPath(root, path));
  return {
    path,
    uid: signed.uid,
    sha256: bytesToHex(sha256Bytes(bytes)),
    fileSha256: claim.fileSha256,
    description: claim.description,
    signedAt: signedAt.toISOString(),
    ...(refUid ? { refUid } : {}),
    ots: { status: 'unstamped', calendars: [] },
  };
}

/**
 * Capture pipeline for one item: copy the original into the case (hashing it
 * on the way), then sign an EAS offchain attestation over the hash. Stamping
 * with OpenTimestamps happens separately (stampCase) so capture works offline.
 */
export async function addEvidence(fs: FileSystemPort, root: string, input: AddEvidenceInput, secrets: CaseSecrets): Promise<EvidenceItem> {
  const manifest = await loadCase(fs, root);
  const id = randomId('ev-');
  const name = safeFileName(input.originalName);
  const path = `originals/${id}/${name}`;
  const tee = input.sha256 ? countingTee(input.source, input.sha256) : hashingTee(input.source);
  await fs.writeStream(joinPath(root, path), tee.stream);
  const { hex, size } = tee.result();
  const capturedAt = input.capturedAt ? new Date(input.capturedAt).toISOString() : nowIso();
  const kind = input.kind ?? guessKind(name);
  const item: EvidenceItem = {
    id,
    seq: manifest.items.reduce((m, i) => Math.max(m, i.seq), 0) + 1,
    kind,
    title: input.title?.trim() || defaultTitle(input.originalName),
    description: input.description?.trim() ?? '',
    significance: input.significance?.trim() ?? '',
    capturedAt,
    addedAt: nowIso(),
    original: { path, originalName: input.originalName, mediaType: input.mediaType ?? mediaTypeFor(name), size, sha256: hex },
    keyPoints: validateKeyPoints(input.keyPoints ?? []),
    derived: [],
    attestations: [],
    ...(input.sourceUrl ? { sourceUrl: input.sourceUrl } : {}),
    ...(input.correspondence ? { correspondence: { ...input.correspondence, at: new Date(input.correspondence.at).toISOString() } } : {}),
  };
  item.attestations.push(await attest(fs, root, manifest, secrets, id, { fileSha256: hex, capturedAt, description: attestedText(item) }));
  manifest.items.push(item);
  await saveCase(fs, root, manifest);
  return item;
}

/** A written note becomes a plain-text evidence file like any other. */
export async function addNote(
  fs: FileSystemPort,
  root: string,
  note: { title: string; text: string; significance?: string; capturedAt?: Date | string; kind?: 'note' | 'message' | 'call'; correspondence?: Correspondence; fileName?: string; description?: string },
  secrets: CaseSecrets,
): Promise<EvidenceItem> {
  const body = utf8ToBytes(note.text.endsWith('\n') ? note.text : `${note.text}\n`);
  return addEvidence(
    fs,
    root,
    {
      source: (async function* () {
        yield body;
      })(),
      originalName: note.fileName ?? 'note.txt',
      mediaType: 'text/plain',
      kind: note.kind ?? 'note',
      title: note.title,
      description: note.description?.trim() || note.text.trim().split('\n')[0]!.slice(0, 200),
      ...(note.significance ? { significance: note.significance } : {}),
      ...(note.capturedAt ? { capturedAt: note.capturedAt } : {}),
      ...(note.correspondence ? { correspondence: note.correspondence } : {}),
    },
    secrets,
  );
}

export function findItem(manifest: CaseManifest, ref: string | number): EvidenceItem {
  const item =
    typeof ref === 'number' || /^\d+$/.test(String(ref))
      ? manifest.items.find((i) => i.seq === Number(ref))
      : manifest.items.find((i) => i.id === ref);
  if (!item) throw new Error(`No evidence item ${ref}`);
  return item;
}

export interface EvidencePatch {
  title?: string;
  description?: string;
  significance?: string;
  keyPoints?: KeyPoint[];
  kind?: EvidenceKind;
  /** Mark an item as correspondence with the landlord, or (null) unmark it. */
  correspondence?: Correspondence | null;
}

/** Edit the RTB details of an item. The original file and existing attestations never change. */
export async function updateEvidence(fs: FileSystemPort, root: string, ref: string | number, patch: EvidencePatch): Promise<EvidenceItem> {
  const m = await loadCase(fs, root);
  const item = findItem(m, ref);
  if (patch.title !== undefined) item.title = patch.title.trim();
  if (patch.description !== undefined) item.description = patch.description.trim();
  if (patch.significance !== undefined) item.significance = patch.significance.trim();
  if (patch.keyPoints !== undefined) item.keyPoints = validateKeyPoints(patch.keyPoints);
  if (patch.kind !== undefined) item.kind = patch.kind;
  if (patch.correspondence === null) delete item.correspondence;
  else if (patch.correspondence !== undefined) item.correspondence = { ...patch.correspondence, at: new Date(patch.correspondence.at).toISOString() };
  await saveCase(fs, root, m);
  return item;
}

/** True if the title or description changed after the latest attestation was signed. */
export function attestationIsStale(item: EvidenceItem): boolean {
  const last = item.attestations[item.attestations.length - 1];
  return !last || last.description !== attestedText(item);
}

/** Sign a new attestation with the current description, linked to the previous one. */
export async function reattest(fs: FileSystemPort, root: string, ref: string | number, secrets: CaseSecrets): Promise<AttestationRecord> {
  const m = await loadCase(fs, root);
  const item = findItem(m, ref);
  const prev = item.attestations[item.attestations.length - 1];
  const rec = await attest(
    fs,
    root,
    m,
    secrets,
    item.id,
    { fileSha256: item.original.sha256, capturedAt: item.capturedAt, description: attestedText(item) },
    prev?.uid,
  );
  item.attestations.push(rec);
  await saveCase(fs, root, m);
  return rec;
}

/** Move an item to a new position; everything else is renumbered 1..n. */
export async function moveEvidence(fs: FileSystemPort, root: string, ref: string | number, toSeq: number): Promise<void> {
  const m = await loadCase(fs, root);
  const item = findItem(m, ref);
  const ordered = [...m.items].sort((a, b) => a.seq - b.seq).filter((i) => i !== item);
  ordered.splice(Math.max(0, Math.min(ordered.length, toSeq - 1)), 0, item);
  ordered.forEach((i, n) => (i.seq = n + 1));
  await saveCase(fs, root, m);
}

/**
 * Take an item out of the package. Its files stay in the case folder (moved
 * under removed/) so nothing that was attested is destroyed.
 */
export async function removeEvidence(fs: FileSystemPort, root: string, ref: string | number): Promise<EvidenceItem> {
  const m = await loadCase(fs, root);
  const item = findItem(m, ref);
  m.items = m.items.filter((i) => i !== item).sort((a, b) => a.seq - b.seq);
  m.items.forEach((i, n) => (i.seq = n + 1));
  await writeJsonAtomic(fs, joinPath(root, 'removed', `${item.id}.json`), item);
  await saveCase(fs, root, m);
  return item;
}

export interface AddDerivedInput {
  source: AsyncIterable<Uint8Array>;
  name: string;
  reason: DerivedFile['reason'];
  tool: string;
  part?: number;
  partCount?: number;
  startSeconds?: number;
  durationSeconds?: number;
}

/**
 * Record an upload-ready copy (compressed or split) of an original. The copy
 * gets its own hash and attestation, which references the original's
 * attestation, so the chain from upload back to original stays checkable.
 */
export async function addDerivedFile(fs: FileSystemPort, root: string, ref: string | number, input: AddDerivedInput, secrets: CaseSecrets): Promise<DerivedFile> {
  const m = await loadCase(fs, root);
  const item = findItem(m, ref);
  const path = `derived/${item.id}/${safeFileName(input.name)}`;
  const tee = hashingTee(input.source);
  await fs.writeStream(joinPath(root, path), tee.stream);
  const { hex, size } = tee.result();
  const prev = item.attestations[item.attestations.length - 1];
  const desc = `${input.reason === 'split' ? `Part ${input.part} of ${input.partCount} of` : `${input.reason[0]!.toUpperCase()}${input.reason.slice(1)} copy of`} ${item.original.sha256} — ${attestedText(item)}`;
  const derived: DerivedFile = {
    path,
    originalName: input.name,
    mediaType: mediaTypeFor(input.name),
    size,
    sha256: hex,
    reason: input.reason,
    fromSha256: item.original.sha256,
    tool: input.tool,
    ...(input.part ? { part: input.part, partCount: input.partCount ?? 1 } : {}),
    ...(input.startSeconds !== undefined ? { startSeconds: input.startSeconds } : {}),
    ...(input.durationSeconds !== undefined ? { durationSeconds: input.durationSeconds } : {}),
    createdAt: nowIso(),
    attestations: [],
  };
  derived.attestations.push(
    await attest(fs, root, m, secrets, `${item.id}-d`, { fileSha256: hex, capturedAt: item.capturedAt, description: desc }, prev?.uid),
  );
  item.derived.push(derived);
  await saveCase(fs, root, m);
  return derived;
}

/** Drop derived copies (for example before re-compressing with other settings). */
export async function clearDerived(fs: FileSystemPort, root: string, ref: string | number): Promise<void> {
  const m = await loadCase(fs, root);
  const item = findItem(m, ref);
  for (const d of item.derived) await fs.remove(joinPath(root, d.path));
  item.derived = [];
  await saveCase(fs, root, m);
}

export function allAttestations(item: EvidenceItem): AttestationRecord[] {
  return [...item.attestations, ...item.derived.flatMap((d) => d.attestations)];
}

// ---------------------------------------------------------------------------
// OpenTimestamps

export interface StampReport {
  stamped: number;
  failed: { path: string; error: string }[];
  alreadyStamped: number;
}

/** Submit every unstamped attestation to the calendars. Safe to run repeatedly; failures stay unstamped for next time. */
export async function stampCase(fs: FileSystemPort, root: string, fetchFn: HttpFetch, cfg: OtsConfig = DEFAULT_OTS_CONFIG): Promise<StampReport> {
  const m = await loadCase(fs, root);
  const report: StampReport = { stamped: 0, failed: [], alreadyStamped: 0 };
  for (const item of m.items) {
    for (const att of allAttestations(item)) {
      if (att.ots.status !== 'unstamped') {
        report.alreadyStamped++;
        continue;
      }
      att.ots.lastAttemptAt = nowIso();
      try {
        const bytes = await fs.readFile(joinPath(root, att.path));
        const res = await otsStamp(sha256Bytes(bytes), fetchFn, cfg);
        const otsPath = `${att.path}.ots`;
        await fs.writeFile(joinPath(root, otsPath), res.proof.toBytes());
        att.ots = { path: otsPath, status: 'pending', calendars: res.calendars, lastAttemptAt: att.ots.lastAttemptAt };
        report.stamped++;
      } catch (e) {
        att.ots.lastError = e instanceof Error ? e.message : String(e);
        report.failed.push({ path: att.path, error: att.ots.lastError });
      }
      await saveCase(fs, root, m);
    }
  }
  return report;
}

export interface UpgradeReport {
  confirmed: number;
  stillPending: number;
  errors: { path: string; error: string }[];
}

/** Ask calendars whether pending stamps are now in a Bitcoin block (usually a few hours after stamping). */
export async function upgradeCase(fs: FileSystemPort, root: string, fetchFn: HttpFetch, cfg: OtsConfig = DEFAULT_OTS_CONFIG): Promise<UpgradeReport> {
  const m = await loadCase(fs, root);
  const report: UpgradeReport = { confirmed: 0, stillPending: 0, errors: [] };
  for (const item of m.items) {
    for (const att of allAttestations(item)) {
      if (att.ots.status !== 'pending' || !att.ots.path) continue;
      att.ots.lastAttemptAt = nowIso();
      try {
        const proof = DetachedTimestampFile.fromBytes(await fs.readFile(joinPath(root, att.ots.path)));
        const res = await otsUpgrade(proof, fetchFn, cfg);
        if (res.changed) await fs.writeFile(joinPath(root, att.ots.path), proof.toBytes());
        if (res.complete) {
          att.ots.status = 'confirmed';
          att.ots.bitcoin = otsVerifyLocal(proof, proof.fileDigest).bitcoin;
          delete att.ots.lastError;
          report.confirmed++;
        } else {
          report.stillPending++;
        }
        if (res.errors.length) {
          att.ots.lastError = res.errors.map((e) => `${e.calendar}: ${e.error}`).join('; ');
          report.errors.push({ path: att.path, error: att.ots.lastError });
        }
      } catch (e) {
        att.ots.lastError = e instanceof Error ? e.message : String(e);
        report.errors.push({ path: att.path, error: att.ots.lastError });
      }
    }
  }
  await saveCase(fs, root, m);
  return report;
}

// ---------------------------------------------------------------------------
// Verification

export interface AttestationVerification {
  path: string;
  uid: string;
  signatureValid: boolean;
  fileHashMatches: boolean;
  caseIdMatches: boolean;
  ots: { status: OtsRecord['status']; digestMatches?: boolean; bitcoin: { height: number; merkleRoot: string }[]; pending: string[] };
  problems: string[];
}

export interface ItemVerification {
  id: string;
  seq: number;
  title: string;
  ok: boolean;
  fileHashMatches: boolean;
  attestations: AttestationVerification[];
  problems: string[];
}

async function verifyAttestation(fs: FileSystemPort, root: string, m: CaseManifest, att: AttestationRecord, fileSha: string): Promise<AttestationVerification> {
  const problems: string[] = [];
  const out: AttestationVerification = {
    path: att.path,
    uid: att.uid,
    signatureValid: false,
    fileHashMatches: false,
    caseIdMatches: false,
    ots: { status: att.ots.status, bitcoin: [], pending: [] },
    problems,
  };
  const p = joinPath(root, att.path);
  if (!(await fs.exists(p))) {
    problems.push(`Attestation file missing: ${att.path}`);
    return out;
  }
  const bytes = await fs.readFile(p);
  const attSha = sha256Bytes(bytes);
  if (bytesToHex(attSha) !== att.sha256) problems.push('Attestation file has changed since it was signed');
  const check = verifyEvidenceAttestation(await readText(fs, p), m.signer.address);
  out.signatureValid = check.valid;
  if (!check.valid) problems.push(`Signature: ${check.reason}`);
  out.fileHashMatches = check.claim?.fileSha256 === fileSha;
  if (check.valid && !out.fileHashMatches) problems.push('Attestation is for a different file hash');
  out.caseIdMatches = check.claim?.caseId.toLowerCase() === m.id.toLowerCase();
  if (check.valid && !out.caseIdMatches) problems.push('Attestation belongs to a different case');
  if (att.ots.path) {
    try {
      const proof = DetachedTimestampFile.fromBytes(await fs.readFile(joinPath(root, att.ots.path)));
      const v = otsVerifyLocal(proof, attSha);
      out.ots.digestMatches = v.digestMatches;
      out.ots.bitcoin = v.bitcoin;
      out.ots.pending = v.pendingCalendars;
      if (!v.digestMatches) problems.push('Timestamp proof is for a different attestation file');
    } catch (e) {
      problems.push(`Timestamp proof unreadable: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}

/**
 * Re-hash every file and check every signature and proof, without network
 * access. Bitcoin block contents are not checked here; see the verification
 * appendix for doing that with `ots verify`.
 */
export async function verifyCase(fs: FileSystemPort, root: string): Promise<ItemVerification[]> {
  const m = await loadCase(fs, root);
  const results: ItemVerification[] = [];
  for (const item of [...m.items].sort((a, b) => a.seq - b.seq)) {
    const problems: string[] = [];
    const p = joinPath(root, item.original.path);
    let fileHashMatches = false;
    if (!(await fs.exists(p))) problems.push(`Original file missing: ${item.original.path}`);
    else {
      const { hex, size } = await sha256Stream(fs.readStream(p));
      fileHashMatches = hex === item.original.sha256 && size === item.original.size;
      if (!fileHashMatches) problems.push('Original file has changed since it was added');
    }
    const atts: AttestationVerification[] = [];
    for (const a of item.attestations) atts.push(await verifyAttestation(fs, root, m, a, item.original.sha256));
    for (const d of item.derived) {
      const dp = joinPath(root, d.path);
      if (!(await fs.exists(dp))) problems.push(`Derived file missing: ${d.path}`);
      else if ((await sha256Stream(fs.readStream(dp))).hex !== d.sha256) problems.push(`Derived file changed: ${d.path}`);
      for (const a of d.attestations) atts.push(await verifyAttestation(fs, root, m, a, d.sha256));
    }
    if (item.attestations.length === 0) problems.push('No attestation');
    const allProblems = [...problems, ...atts.flatMap((a) => a.problems)];
    results.push({ id: item.id, seq: item.seq, title: item.title, ok: allProblems.length === 0, fileHashMatches, attestations: atts, problems: allProblems });
  }
  return results;
}

/** Overall stamp state of an item: the weakest state among its attestations. */
export function itemStampStatus(item: EvidenceItem): OtsRecord['status'] {
  const states = allAttestations(item).map((a) => a.ots.status);
  if (states.length === 0 || states.includes('unstamped')) return 'unstamped';
  if (states.includes('pending')) return 'pending';
  return 'confirmed';
}

export { extensionOf };
