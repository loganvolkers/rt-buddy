/**
 * The open case-folder format. See docs/case-folder-format.md. Every field
 * here is stored in case.json, which is plain JSON any tool can read.
 */

export const CASE_FORMAT = 'rt-buddy/case';
export const CASE_FORMAT_VERSION = 1;

export type EvidenceKind = 'photo' | 'video' | 'audio' | 'document' | 'screenshot' | 'note' | 'link' | 'message' | 'call';

/** Who a piece of correspondence went between, from the tenant's side. */
export type CorrespondenceDirection = 'to-landlord' | 'from-landlord' | 'other';
export type CorrespondenceChannel = 'email' | 'text' | 'whatsapp' | 'call' | 'in-person' | 'letter' | 'portal' | 'other';
export type CorrespondenceStatus = 'draft-sent' | 'sent' | 'received' | 'call-answered' | 'call-unanswered';

/**
 * Optional on any item: marks it as a message, call or letter between the
 * tenant and the landlord, so it appears in the correspondence log.
 */
export interface Correspondence {
  direction: CorrespondenceDirection;
  channel: CorrespondenceChannel;
  /** As the tenant names them: "Landlord", "Property manager". */
  counterpart: string;
  /** When it was sent, received or took place (confirmed by the tenant), not when it was added. ISO 8601. */
  at: string;
  status: CorrespondenceStatus;
  /** The letter template it was written from. */
  template?: { id: string; version: string };
  /** Set when the tenant chose an RTB method of service (rules.service.methods key). */
  serviceMethod?: string;
  /** Computed from the rules when serviceMethod is set. */
  deemedReceivedAt?: string;
  /** For calls to the landlord's emergency contact (RTA s. 33). */
  emergencyContact?: boolean;
  /** Item id of the message this item proves was sent (a screenshot of the sent email, a mail receipt). */
  proofOf?: string;
  /** Item id of the message this one answers. */
  inReplyTo?: string;
}

export type IssueStage = 'capture' | 'reported' | 'following-up' | 'final-notice' | 'applied' | 'served' | 'evidence' | 'hearing' | 'resolved';

export interface Reminder {
  id: string;
  /** ISO 8601 date-time. */
  due: string;
  label: string;
  done?: boolean;
}

/** The problem a case is about, from the first sign of it, before any dispute. */
export interface CaseIssue {
  /** An issueTypes id from the letters file, e.g. "repair". */
  type: string;
  /** What is wrong, in the tenant's words. Fills in letters. */
  detail?: string;
  startedAt: string;
  stage: IssueStage;
  stageHistory: { stage: IssueStage; at: string }[];
  reminders: Reminder[];
}

/** Tenancy details used to fill in letters. Personal data, so kept in secrets.enc.json. */
export interface TenancyDetails {
  tenantName?: string;
  tenantAddress?: string;
  tenantPhone?: string;
  landlordName?: string;
  landlordAddress?: string;
  landlordPhone?: string;
  landlordEmail?: string;
  /** The landlord gave this email address as an address for service (for example on form RTB-51). */
  landlordEmailForService?: boolean;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
}

export interface FileRef {
  /** Path relative to the case folder, using forward slashes. */
  path: string;
  /** File name as originally captured or imported. */
  originalName: string;
  mediaType: string;
  size: number;
  sha256: string;
}

export interface KeyPoint {
  /** Time code in the recording, H:MM:SS or MM:SS. */
  at: string;
  note: string;
}

export type StampStatus = 'unstamped' | 'pending' | 'confirmed';

export interface OtsRecord {
  /** The .ots proof file, relative to the case folder. Absent until a calendar answered. */
  path?: string;
  status: StampStatus;
  /** Calendars that returned a commitment. */
  calendars: string[];
  /** Filled in once a Bitcoin attestation is present. */
  bitcoin?: { height: number; merkleRoot: string }[];
  lastAttemptAt?: string;
  lastError?: string;
}

export interface AttestationRecord {
  /** Signed EAS offchain attestation JSON, relative to the case folder. Never rewritten. */
  path: string;
  uid: string;
  /** SHA-256 of the attestation file bytes. This is what OpenTimestamps stamps. */
  sha256: string;
  /** What was signed. Kept here so the UI can tell when the description has changed since. */
  fileSha256: string;
  description: string;
  signedAt: string;
  /** Previous attestation this one replaces (for example after editing the description). */
  refUid?: string;
  ots: OtsRecord;
}

export interface DerivedFile extends FileRef {
  /** Why the copy exists, e.g. "compressed" or "split". */
  reason: 'compressed' | 'split' | 'converted';
  fromSha256: string;
  tool: string;
  /** 1-based part number when an original was split. */
  part?: number;
  partCount?: number;
  /** For split recordings: where this part starts in the original, and how long it is. */
  startSeconds?: number;
  durationSeconds?: number;
  createdAt: string;
  attestations: AttestationRecord[];
}

export interface EvidenceItem {
  id: string;
  /** Sequential RTB evidence number, starting at 1. */
  seq: number;
  kind: EvidenceKind;
  title: string;
  description: string;
  significance: string;
  /** When the evidence was captured (photo taken, recording made). ISO 8601. */
  capturedAt: string;
  addedAt: string;
  original: FileRef;
  keyPoints: KeyPoint[];
  /** Upload-ready copies (compressed or split) used in the package instead of the original. */
  derived: DerivedFile[];
  attestations: AttestationRecord[];
  /** For kind "link": the URL that was captured. Links cannot be evidence on their own. */
  sourceUrl?: string;
  /** Present when the item is correspondence with the landlord. */
  correspondence?: Correspondence;
}

export interface SignerInfo {
  type: 'eas-offchain';
  /** Ethereum-style address of the case's local signing key. Not tied to any account or funds. */
  address: string;
  schema: string;
  schemaUid: string;
  domain: { name: string; version: string; chainId: string; verifyingContract: string };
}

export interface CaseManifest {
  format: typeof CASE_FORMAT;
  formatVersion: number;
  /** Random 32-byte id (hex, 0x-prefixed). Contains no personal data; used as caseId in attestations. */
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** IANA time zone used for dates in file names and summaries. */
  timeZone: string;
  rules: { id: string; version: string };
  signer: SignerInfo;
  /** True when an RTB file number / access code is stored in secrets.enc.json. */
  hasRtbDetails: boolean;
  /** Present when the case was started from a problem ("Something's wrong") rather than an existing dispute. */
  issue?: CaseIssue;
  /** True when tenancy details (names, addresses) are stored in secrets.enc.json. */
  hasTenancyDetails?: boolean;
  items: EvidenceItem[];
}

/** Stored encrypted in secrets.enc.json. Never exported in an evidence package. */
export interface CaseSecrets {
  rtbFileNumber?: string;
  disputeAccessCode?: string;
  tenancy?: TenancyDetails;
  /** secp256k1 private key (0x hex) used to sign offchain attestations. */
  signingKey: string;
}

export const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.m4v', '.avi', '.mkv', '.webm', '.3gp', '.wmv'];
export const AUDIO_EXTENSIONS = ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.opus', '.amr', '.flac', '.3ga'];
export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp', '.gif', '.tif', '.tiff', '.bmp'];

const MEDIA_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.heic': 'image/heic', '.heif': 'image/heif',
  '.webp': 'image/webp', '.gif': 'image/gif', '.tif': 'image/tiff', '.tiff': 'image/tiff', '.bmp': 'image/bmp',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/x-m4v', '.avi': 'video/x-msvideo',
  '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.3gp': 'video/3gpp', '.wmv': 'video/x-ms-wmv',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.opus': 'audio/opus', '.amr': 'audio/amr', '.flac': 'audio/flac', '.3ga': 'audio/3gpp',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.html': 'text/html', '.htm': 'text/html', '.eml': 'message/rfc822', '.json': 'application/json',
};

export function extensionOf(name: string): string {
  const m = /\.[^./\\]+$/.exec(name);
  return m ? m[0].toLowerCase() : '';
}

export function mediaTypeFor(name: string): string {
  return MEDIA_TYPES[extensionOf(name)] ?? 'application/octet-stream';
}

export function isVideo(ref: { mediaType: string; originalName?: string; path?: string }): boolean {
  if (ref.mediaType.startsWith('video/')) return true;
  return VIDEO_EXTENSIONS.includes(extensionOf(ref.originalName ?? ref.path ?? ''));
}

export function guessKind(name: string): EvidenceKind {
  const ext = extensionOf(name);
  if (VIDEO_EXTENSIONS.includes(ext)) return 'video';
  if (AUDIO_EXTENSIONS.includes(ext)) return 'audio';
  if (IMAGE_EXTENSIONS.includes(ext)) return /screenshot|screen[ _-]?shot/i.test(name) ? 'screenshot' : 'photo';
  if (['.url', '.webloc', '.desktop'].includes(ext)) return 'link';
  return 'document';
}
