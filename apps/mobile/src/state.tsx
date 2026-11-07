import { type ReactNode, createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  type AddEvidenceInput,
  type CaseManifest,
  type CaseSecrets,
  addEvidence,
  joinPath,
  loadCase,
  randomBytes,
  readExifCaptureDate,
  unlockCase,
} from '@rt-buddy/core';
import { File } from 'expo-file-system';
import { readHead, readUri } from './expo-fs';
import { CASES_DIR, type Vault, openVault } from './vault';

const VaultContext = createContext<Vault | null>(null);

export function VaultProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const [vault, setVault] = useState<Vault | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    openVault().then(setVault, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  if (error) throw new Error(`Could not open the vault: ${error}`);
  if (!vault) return <>{fallback}</>;
  return <VaultContext.Provider value={vault}>{children}</VaultContext.Provider>;
}

export function useVault(): Vault {
  const v = useContext(VaultContext);
  if (!v) throw new Error('Vault not open');
  return v;
}

export function caseRoot(id: string): string {
  return joinPath(CASES_DIR, id);
}

/** Case folders are named with a random id, so titles never appear in file names. */
export function newCaseId(): string {
  return `c-${Array.from(randomBytes(6), (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export interface CaseSummary {
  id: string;
  manifest: CaseManifest;
}

export function useCases() {
  const vault = useVault();
  const [cases, setCases] = useState<CaseSummary[] | null>(null);
  const reload = useCallback(async () => {
    const ids = await vault.fs.list(CASES_DIR);
    const out: CaseSummary[] = [];
    for (const id of ids) {
      try {
        out.push({ id, manifest: await loadCase(vault.fs, caseRoot(id)) });
      } catch {
        // Half-written or foreign folder: skip it.
      }
    }
    out.sort((a, b) => b.manifest.updatedAt.localeCompare(a.manifest.updatedAt));
    setCases(out);
  }, [vault]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { cases, reload };
}

export function useCase(id: string) {
  const vault = useVault();
  const [manifest, setManifest] = useState<CaseManifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setManifest(await loadCase(vault.fs, caseRoot(id)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [vault, id]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { manifest, error, reload, root: caseRoot(id), vault };
}

export async function caseSecrets(vault: Vault, id: string): Promise<CaseSecrets> {
  return unlockCase(vault.fs, caseRoot(id), { key: vault.key });
}

/**
 * Bring a captured or picked file into the vault: stream it in (hashing and
 * encrypting as it goes), sign it, then delete the plain temporary copy.
 */
export async function importFile(
  vault: Vault,
  id: string,
  file: { uri: string; name: string; mimeType?: string | null; lastModified?: number | null },
  details: Omit<AddEvidenceInput, 'source' | 'originalName'> & { capturedNow?: boolean },
) {
  const manifest = await loadCase(vault.fs, caseRoot(id));
  let capturedAt: Date | undefined = details.capturedNow ? new Date() : undefined;
  if (!capturedAt && /\.jpe?g$/i.test(file.name)) capturedAt = readExifCaptureDate(await readHead(file.uri), manifest.timeZone) ?? undefined;
  if (!capturedAt && file.lastModified) capturedAt = new Date(file.lastModified);
  const { capturedNow: _ignored, ...rest } = details;
  const item = await addEvidence(
    vault.fs,
    caseRoot(id),
    {
      ...rest,
      source: readUri(file.uri),
      originalName: file.name,
      ...(file.mimeType ? { mediaType: file.mimeType } : {}),
      ...(capturedAt ? { capturedAt } : {}),
    },
    await caseSecrets(vault, id),
  );
  try {
    const tmp = new File(file.uri);
    if (tmp.exists && tmp.uri.includes('/cache/')) tmp.delete();
  } catch {
    // Not ours to delete (for example a document provider URI).
  }
  return item;
}
