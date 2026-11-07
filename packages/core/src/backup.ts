import { Unzip, UnzipInflate, UnzipPassThrough, Zip, ZipPassThrough } from 'fflate';
import { MANIFEST_FILE, SECRETS_FILE, loadCase, unlockCase } from './case';
import { bytesToUtf8, utf8ToBytes } from './bytes';
import { type FileSystemPort, joinPath, writeJsonAtomic } from './fs';
import type { CaseManifest } from './model';
import { type SealedEnvelope, type Unlock, openSecrets, sealSecrets } from './secrets';

export interface ZipEntry {
  name: string;
  open: () => AsyncIterable<Uint8Array>;
}

/** Stream entries into a stored (uncompressed) zip, one chunk at a time. */
export async function* zipEntries(entries: ZipEntry[], mtime?: Date): AsyncGenerator<Uint8Array> {
  const queue: Uint8Array[] = [];
  let error: Error | null = null;
  const zip = new Zip((err, data) => {
    if (err) error = err;
    else queue.push(data);
  });
  const drain = function* () {
    if (error) throw error;
    while (queue.length) yield queue.shift()!;
  };
  for (const e of entries) {
    const entry = new ZipPassThrough(e.name);
    if (mtime) entry.mtime = mtime;
    zip.add(entry);
    for await (const chunk of e.open()) {
      entry.push(chunk);
      yield* drain();
    }
    entry.push(new Uint8Array(0), true);
    yield* drain();
  }
  zip.end();
  yield* drain();
}

/** A simple async channel: push chunks in, iterate them out. */
class Channel implements AsyncIterable<Uint8Array> {
  private items: Uint8Array[] = [];
  private closed = false;
  private wake: (() => void) | null = null;

  push(b: Uint8Array) {
    this.items.push(b);
    this.wake?.();
  }

  close() {
    this.closed = true;
    this.wake?.();
  }

  get size() {
    return this.items.length;
  }

  async *[Symbol.asyncIterator]() {
    for (;;) {
      if (this.items.length) {
        yield this.items.shift()!;
        continue;
      }
      if (this.closed) return;
      await new Promise<void>((r) => (this.wake = r));
      this.wake = null;
    }
  }
}

/**
 * Unzip a stream into a folder, one file at a time, without loading the
 * archive into memory. Rejects paths that would escape the folder.
 */
export async function unzipTo(source: AsyncIterable<Uint8Array>, fs: FileSystemPort, destDir: string, opts: { stripPrefix?: string } = {}): Promise<string[]> {
  const names: string[] = [];
  let current: { ch: Channel; done: Promise<void> } | null = null;
  const events: ({ type: 'file'; name: string } | { type: 'data'; data: Uint8Array } | { type: 'end' } | { type: 'error'; error: Error })[] = [];
  const un = new Unzip((file) => {
    events.push({ type: 'file', name: file.name });
    file.ondata = (err, data, final) => {
      if (err) events.push({ type: 'error', error: err });
      else {
        if (data.length) events.push({ type: 'data', data });
        if (final) events.push({ type: 'end' });
      }
    };
    file.start();
  });
  un.register(UnzipPassThrough);
  un.register(UnzipInflate);

  const handle = async () => {
    while (events.length) {
      const ev = events.shift()!;
      if (ev.type === 'error') throw ev.error;
      if (ev.type === 'file') {
        let rel = ev.name;
        if (opts.stripPrefix && rel.startsWith(opts.stripPrefix)) rel = rel.slice(opts.stripPrefix.length);
        if (rel.endsWith('/') || rel === '') {
          current = null;
          continue;
        }
        if (rel.split('/').some((p) => p === '..' || p === '') || rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) {
          throw new Error(`Unsafe path in archive: ${ev.name}`);
        }
        const ch = new Channel();
        current = { ch, done: fs.writeStream(joinPath(destDir, rel), ch) };
        names.push(rel);
      } else if (ev.type === 'data') {
        current?.ch.push(ev.data);
      } else if (ev.type === 'end' && current) {
        const c: { ch: Channel; done: Promise<void> } = current;
        c.ch.close();
        await c.done;
        current = null;
      }
    }
    // Let the writer catch up before reading more input.
    const c = current as { ch: Channel } | null;
    while (c && c.ch.size > 8) await new Promise((r) => setTimeout(r, 0));
  };

  let prev: Uint8Array | null = null;
  for await (const chunk of source) {
    if (prev) {
      un.push(prev, false);
      await handle();
    }
    prev = chunk;
  }
  un.push(prev ?? new Uint8Array(0), true);
  await handle();
  return names;
}

export const BACKUP_README = `RT Buddy case backup
====================
This zip is a complete RT Buddy case in the open case-folder format
(see docs/case-folder-format.md in the RT Buddy repository).

- case.json: the case manifest (titles, descriptions, hashes).
- originals/: the evidence files exactly as captured.
- attestations/: signed records (.eas.json) and timestamp proofs (.ots).
- secrets.enc.json: RTB file number, dispute access code and the case's
  signing key, encrypted with the backup passphrase.

Anyone who has this file can see your evidence. Store it somewhere you trust.
Restore it with the RT Buddy app (Back up / restore) or "rtb case import".
`;

/**
 * Write a portable backup of a case: every file in the open format, with the
 * secrets re-sealed under a passphrase so the backup can be restored on
 * another device (phone ↔ computer). Goes only where the user sends it.
 */
export async function writeCaseBackup(
  fs: FileSystemPort,
  root: string,
  unlock: Unlock,
  out: { fs: FileSystemPort; path: string },
  passphrase: string,
  opts: { scrypt?: { N: number; r: number; p: number }; folderName?: string } = {},
): Promise<void> {
  const manifest = await loadCase(fs, root);
  const secrets = await unlockCase(fs, root, unlock);
  const sealed = await sealSecrets(secrets, { passphrase, ...(opts.scrypt ? { scrypt: opts.scrypt } : {}) });
  const prefix = `${opts.folderName ?? 'rt-buddy-case'}/`;
  const files = await listFiles(fs, root);
  const entries: ZipEntry[] = [
    {
      name: `${prefix}${SECRETS_FILE}`,
      open: async function* () {
        yield utf8ToBytes(`${JSON.stringify(sealed, null, 2)}\n`);
      },
    },
    {
      name: `${prefix}BACKUP-README.txt`,
      open: async function* () {
        yield utf8ToBytes(BACKUP_README);
      },
    },
    ...files
      .filter((f) => f !== SECRETS_FILE && !f.endsWith('.tmp') && !f.endsWith('.partial'))
      .map((f) => ({ name: `${prefix}${f}`, open: () => fs.readStream(joinPath(root, f)) })),
  ];
  await out.fs.writeStream(out.path, zipEntries(entries, new Date(manifest.updatedAt)));
}

async function listFiles(fs: FileSystemPort, dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  for (const name of await fs.list(dir)) {
    const full = joinPath(dir, name);
    if (await fs.isDirectory(full)) out.push(...(await listFiles(fs, full, `${prefix}${name}/`)));
    else out.push(`${prefix}${name}`);
  }
  return out.sort();
}

/**
 * Restore a backup zip into a new case folder and re-seal its secrets for
 * this device (a passphrase on desktop, the vault key on the phone).
 */
export async function importCaseBackup(
  source: AsyncIterable<Uint8Array>,
  fs: FileSystemPort,
  destRoot: string,
  passphrase: string,
  to: Unlock,
): Promise<CaseManifest> {
  if (await fs.exists(joinPath(destRoot, MANIFEST_FILE))) throw new Error(`A case already exists at ${destRoot}`);
  const staging = `${destRoot}.importing`;
  await fs.remove(staging);
  try {
    const names = await unzipTo(source, fs, staging);
    const top = new Set(names.map((n) => n.split('/')[0]));
    const inner = top.size === 1 && !names.includes(MANIFEST_FILE) ? `${[...top][0]}/` : '';
    if (!names.includes(`${inner}${MANIFEST_FILE}`)) throw new Error('This zip is not an RT Buddy case backup (no case.json).');
    const caseDir = joinPath(staging, inner);
    const sealed = JSON.parse(bytesToUtf8(await fs.readFile(joinPath(caseDir, SECRETS_FILE)))) as SealedEnvelope;
    const secrets = await openSecrets(sealed, { passphrase });
    await writeJsonAtomic(fs, joinPath(caseDir, SECRETS_FILE), await sealSecrets(secrets, to));
    await fs.remove(joinPath(caseDir, 'BACKUP-README.txt'));
    const manifest = await loadCase(fs, caseDir);
    for (const n of names) {
      if (!n.startsWith(inner)) continue;
      const rel = n.slice(inner.length);
      if (rel === 'BACKUP-README.txt') continue;
      await fs.rename(joinPath(caseDir, rel), joinPath(destRoot, rel));
    }
    return manifest;
  } finally {
    await fs.remove(staging);
  }
}
