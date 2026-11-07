import {
  NO_EXPIRATION,
  Offchain,
  OffchainAttestationVersion,
  SchemaEncoder,
  SchemaRegistry,
  ZERO_BYTES32,
  EAS,
} from '@ethereum-attestation-service/eas-sdk';
import { Wallet, ZeroAddress, getAddress } from 'ethers';
import { bytesToHex, randomBytes } from './bytes';
import type { SignerInfo } from './model';

/**
 * The attestation schema. It holds no personal data: a file hash, a capture
 * time, a random case id, and the item's description at the time of signing.
 * The schema is never registered on any chain; it only feeds the UID.
 */
export const EVIDENCE_SCHEMA = 'bytes32 fileHash,uint64 capturedAt,bytes32 caseId,string description';
export const EVIDENCE_SCHEMA_UID: string = SchemaRegistry.getSchemaUID(EVIDENCE_SCHEMA, ZeroAddress, false);

/**
 * EIP-712 domain. We use the Ethereum mainnet EAS contract's domain so
 * standard EAS tooling recognises the format. Nothing is ever sent onchain;
 * the domain only scopes the signature.
 */
export const EAS_DOMAIN_CONFIG = {
  address: '0xA1207F3BBa224E2c9c3c6D5aF63D0eb1582Ce587',
  version: '0.26',
  chainId: 1n,
} as const;

export const ATTESTATION_FILE_FORMAT = 'rt-buddy/eas-offchain';

export interface EvidenceClaim {
  /** SHA-256 of the evidence file, lowercase hex without 0x. */
  fileSha256: string;
  /** When the evidence was captured. */
  capturedAt: Date;
  /** The case's random 0x-prefixed 32-byte id. */
  caseId: string;
  description: string;
}

function offchain(domain = EAS_DOMAIN_CONFIG): Offchain {
  const eas = new EAS(domain.address);
  return new Offchain({ address: domain.address, version: domain.version, chainId: domain.chainId }, OffchainAttestationVersion.Version2, eas);
}

/** A fresh secp256k1 key for one case. It holds no funds and is never linked to an account. */
export function createSigningKey(): string {
  for (;;) {
    const hex = `0x${bytesToHex(randomBytes(32))}`;
    try {
      return new Wallet(hex).privateKey;
    } catch {
      // Out of curve range (astronomically unlikely); draw again.
    }
  }
}

export function signerAddress(privateKey: string): string {
  return new Wallet(privateKey).address;
}

export function signerInfo(privateKey: string): SignerInfo {
  return {
    type: 'eas-offchain',
    address: signerAddress(privateKey),
    schema: EVIDENCE_SCHEMA,
    schemaUid: EVIDENCE_SCHEMA_UID,
    domain: {
      name: 'EAS Attestation',
      version: EAS_DOMAIN_CONFIG.version,
      chainId: EAS_DOMAIN_CONFIG.chainId.toString(),
      verifyingContract: EAS_DOMAIN_CONFIG.address,
    },
  };
}

export function newCaseId(): string {
  return `0x${bytesToHex(randomBytes(32))}`;
}

function toUnixSeconds(d: Date): bigint {
  const ms = d.getTime();
  if (Number.isNaN(ms)) throw new Error('Invalid date');
  return BigInt(Math.floor(ms / 1000));
}

export interface SignedAttestationFile {
  /** Exact bytes to write to disk. Never re-serialise: the OTS proof covers these bytes. */
  text: string;
  uid: string;
}

/**
 * Sign an offchain attestation for one evidence file. The output is the
 * standard EAS "offchain attestation package" ({ sig, signer }) plus the
 * schema text so anyone can decode `data` without looking anything up.
 */
export async function signEvidence(
  privateKey: string,
  claim: EvidenceClaim,
  opts: { refUid?: string; signedAt?: Date } = {},
): Promise<SignedAttestationFile> {
  if (!/^[0-9a-f]{64}$/.test(claim.fileSha256)) throw new Error('fileSha256 must be 64 lowercase hex characters');
  if (!/^0x[0-9a-f]{64}$/i.test(claim.caseId)) throw new Error('caseId must be 0x-prefixed 32-byte hex');
  const wallet = new Wallet(privateKey);
  const data = new SchemaEncoder(EVIDENCE_SCHEMA).encodeData([
    { name: 'fileHash', value: `0x${claim.fileSha256}`, type: 'bytes32' },
    { name: 'capturedAt', value: toUnixSeconds(claim.capturedAt), type: 'uint64' },
    { name: 'caseId', value: claim.caseId, type: 'bytes32' },
    { name: 'description', value: claim.description, type: 'string' },
  ]);
  const sig = await offchain().signOffchainAttestation(
    {
      recipient: ZeroAddress,
      expirationTime: NO_EXPIRATION,
      time: toUnixSeconds(opts.signedAt ?? new Date()),
      revocable: false,
      schema: EVIDENCE_SCHEMA_UID,
      refUID: opts.refUid ?? ZERO_BYTES32,
      data,
    },
    wallet,
  );
  const pkg = { sig, signer: wallet.address, schema: EVIDENCE_SCHEMA, format: ATTESTATION_FILE_FORMAT };
  const text = `${JSON.stringify(pkg, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2)}\n`;
  return { text, uid: sig.uid };
}

export interface AttestationCheck {
  valid: boolean;
  reason?: string;
  uid?: string;
  signer?: string;
  signedAt?: Date;
  refUid?: string;
  claim?: EvidenceClaim;
  /** True if the domain and schema are the ones RT Buddy uses. */
  expectedFormat?: boolean;
}

/** Verify a .eas.json file: signature, UID, and decode the signed claim. Works offline. */
export function verifyEvidenceAttestation(text: string, expectedSigner?: string): AttestationCheck {
  let pkg: { sig?: any; signer?: string };
  try {
    pkg = JSON.parse(text);
  } catch {
    return { valid: false, reason: 'Not valid JSON' };
  }
  const sig = pkg.sig;
  if (!sig?.domain || !sig?.message || !pkg.signer) return { valid: false, reason: 'Not an EAS offchain attestation package' };
  const domain = {
    address: String(sig.domain.verifyingContract),
    version: String(sig.domain.version),
    chainId: BigInt(sig.domain.chainId),
  } as const;
  const attestation = {
    ...sig,
    domain: { ...sig.domain, chainId: BigInt(sig.domain.chainId) },
    message: {
      ...sig.message,
      time: BigInt(sig.message.time),
      expirationTime: BigInt(sig.message.expirationTime),
    },
  };
  let ok = false;
  try {
    ok = offchain(domain as any).verifyOffchainAttestationSignature(pkg.signer, attestation);
  } catch (e) {
    return { valid: false, reason: `Signature check failed: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!ok) return { valid: false, reason: 'Signature or UID does not match' };
  if (expectedSigner && getAddress(expectedSigner) !== getAddress(pkg.signer)) {
    return { valid: false, reason: `Signed by ${pkg.signer}, expected ${expectedSigner}` };
  }
  let decoded: { name: string; value: { value: unknown } }[];
  try {
    decoded = new SchemaEncoder(EVIDENCE_SCHEMA).decodeData(sig.message.data) as any;
  } catch {
    return { valid: false, reason: 'Attestation data does not match the RT Buddy schema' };
  }
  const field = (n: string) => decoded.find((d) => d.name === n)?.value.value;
  const fileHash = String(field('fileHash')).replace(/^0x/, '').toLowerCase();
  const capturedAt = new Date(Number(field('capturedAt') as bigint) * 1000);
  return {
    valid: true,
    uid: sig.uid,
    signer: getAddress(pkg.signer),
    signedAt: new Date(Number(BigInt(sig.message.time)) * 1000),
    ...(sig.message.refUID && sig.message.refUID !== ZERO_BYTES32 ? { refUid: sig.message.refUID } : {}),
    claim: { fileSha256: fileHash, capturedAt, caseId: String(field('caseId')), description: String(field('description')) },
    expectedFormat:
      sig.message.schema === EVIDENCE_SCHEMA_UID &&
      getAddress(domain.address) === getAddress(EAS_DOMAIN_CONFIG.address) &&
      domain.chainId === EAS_DOMAIN_CONFIG.chainId,
  };
}
