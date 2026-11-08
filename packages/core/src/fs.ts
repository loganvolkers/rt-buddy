import { bytesToUtf8, concatBytes, utf8ToBytes } from './bytes';
import { sha256Stream } from './hash';

/**
 * Everything core needs from a file system. The CLI implements it with
 * node:fs, the app with expo-file-system, tests with MemoryFileSystem.
 * Paths are strings joined with "/".
 */
export interface FileSystemPort {
  readFile(path: string): Promise<Uint8Array>;
  /** Creates parent directories as needed. */
  writeFile(path: string, data: Uint8Array): Promise<void>;
  readStream(path: string): AsyncIterable<Uint8Array>;
  /** Creates parent directories as needed. */
  writeStream(path: string, source: AsyncIterable<Uint8Array>): Promise<void>;
  exists(path: string): Promise<boolean>;
  size(path: string): Promise<number>;
  /** Names of entries directly inside a directory. Empty if it does not exist. */
  list(dir: string): Promise<string[]>;
  isDirectory(path: string): Promise<boolean>;
  mkdirp(dir: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  /**
   * Optional native SHA-256 of a stored file (lowercase hex). Phones provide
   * it because hashing in JavaScript is slow there. Must hash the bytes a
   * reader of this port would see, so encrypted stores do not provide it.
   */
  sha256?(path: string): Promise<string>;
}

export function joinPath(...parts: string[]): string {
  let joined = parts
    .filter((p) => p !== '')
    .join('/')
    .replace(/\/{2,}/g, '/');
  if (joined.length > 1 && joined.endsWith('/')) joined = joined.slice(0, -1);
  return joined || '/';
}

export function dirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i <= 0 ? (i === 0 ? '/' : '.') : path.slice(0, i);
}

export function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export async function readText(fs: FileSystemPort, path: string): Promise<string> {
  return bytesToUtf8(await fs.readFile(path));
}

export async function writeText(fs: FileSystemPort, path: string, text: string): Promise<void> {
  await fs.writeFile(path, utf8ToBytes(text));
}

export async function readJson<T>(fs: FileSystemPort, path: string): Promise<T> {
  return JSON.parse(await readText(fs, path)) as T;
}

/** Write JSON via a temp file and rename, so a crash never leaves half a manifest. */
export async function writeJsonAtomic(fs: FileSystemPort, path: string, value: unknown): Promise<void> {
  const tmp = `${path}.tmp`;
  await writeText(fs, tmp, `${JSON.stringify(value, null, 2)}\n`);
  await fs.rename(tmp, path);
}

/** SHA-256 of a stored file: the port's native hash if it has one, else a streaming hash. */
export async function hashStoredFile(fs: FileSystemPort, path: string): Promise<string> {
  if (fs.sha256) return (await fs.sha256(path)).toLowerCase();
  return (await sha256Stream(fs.readStream(path))).hex;
}

export async function copyFile(from: FileSystemPort, fromPath: string, to: FileSystemPort, toPath: string): Promise<void> {
  await to.writeStream(toPath, from.readStream(fromPath));
}

/** In-memory file system for tests. */
export class MemoryFileSystem implements FileSystemPort {
  readonly files = new Map<string, Uint8Array>();
  private dirs = new Set<string>(['/']);

  constructor(private readonly chunkSize = 64 * 1024) {}

  private norm(p: string) {
    return joinPath(p.startsWith('/') ? p : `/${p}`);
  }

  async readFile(path: string) {
    const f = this.files.get(this.norm(path));
    if (!f) throw new Error(`ENOENT: ${path}`);
    return f.slice();
  }

  async writeFile(path: string, data: Uint8Array) {
    const p = this.norm(path);
    await this.mkdirp(dirname(p));
    this.files.set(p, data.slice());
  }

  async *readStream(path: string) {
    const f = await this.readFile(path);
    for (let o = 0; o < f.length; o += this.chunkSize) yield f.subarray(o, o + this.chunkSize);
  }

  async writeStream(path: string, source: AsyncIterable<Uint8Array>) {
    const parts: Uint8Array[] = [];
    for await (const c of source) parts.push(c.slice());
    await this.writeFile(path, concatBytes(...parts));
  }

  async exists(path: string) {
    const p = this.norm(path);
    return this.files.has(p) || this.dirs.has(p);
  }

  async size(path: string) {
    return (await this.readFile(path)).length;
  }

  async list(dir: string) {
    const d = this.norm(dir);
    const prefix = d === '/' ? '/' : `${d}/`;
    const names = new Set<string>();
    for (const p of [...this.files.keys(), ...this.dirs]) {
      if (p.startsWith(prefix) && p !== d) names.add(p.slice(prefix.length).split('/')[0]!);
    }
    return [...names].sort();
  }

  async isDirectory(path: string) {
    return this.dirs.has(this.norm(path));
  }

  async mkdirp(dir: string) {
    let p = this.norm(dir);
    while (p !== '/' && !this.dirs.has(p)) {
      this.dirs.add(p);
      p = dirname(p);
    }
  }

  async rename(from: string, to: string) {
    const f = await this.readFile(from);
    this.files.delete(this.norm(from));
    await this.writeFile(to, f);
  }

  async remove(path: string) {
    const p = this.norm(path);
    this.files.delete(p);
    for (const k of [...this.files.keys()]) if (k.startsWith(`${p}/`)) this.files.delete(k);
    for (const k of [...this.dirs]) if (k === p || k.startsWith(`${p}/`)) this.dirs.delete(k);
  }
}
