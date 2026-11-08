import { Directory, File, FileMode } from 'expo-file-system';
import type { FileSystemPort } from '@rt-buddy/core';

const CHUNK = 256 * 1024;

/** Read any file:// URI (for example a camera or picker result) in chunks. */
export async function* readUri(uri: string): AsyncGenerator<Uint8Array> {
  const handle = new File(uri).open(FileMode.ReadOnly);
  try {
    for (;;) {
      const bytes = await handle.readBytes(CHUNK);
      if (bytes.length === 0) break;
      yield bytes;
    }
  } finally {
    handle.close();
  }
}

/** Native SHA-256 of any file:// URI. */
export async function sha256Uri(uri: string): Promise<string> {
  return (await new File(uri).digest('SHA-256')).toLowerCase();
}

/** First bytes of a file, for EXIF dates. */
export async function readHead(uri: string, length = 256 * 1024): Promise<Uint8Array> {
  const handle = new File(uri).open(FileMode.ReadOnly);
  try {
    return await handle.readBytes(length);
  } finally {
    handle.close();
  }
}

/**
 * FileSystemPort over expo-file-system, rooted at one directory. Core paths
 * like "/cases/abc/case.json" are resolved inside that directory.
 */
export class ExpoFileSystem implements FileSystemPort {
  private readonly base: string;

  constructor(root: Directory) {
    if (!root.exists) root.create({ intermediates: true, idempotent: true });
    this.base = root.uri.endsWith('/') ? root.uri : `${root.uri}/`;
  }

  /** file:// URI for a core path, e.g. to hand to the share sheet. */
  uri(path: string): string {
    return this.base + path.replace(/^\/+/, '');
  }

  private file(path: string) {
    return new File(this.uri(path));
  }

  private dir(path: string) {
    return new Directory(this.uri(path));
  }

  private ensureParent(path: string) {
    const parent = this.file(path).parentDirectory;
    if (!parent.exists) parent.create({ intermediates: true, idempotent: true });
  }

  async readFile(path: string) {
    return this.file(path).bytes();
  }

  async writeFile(path: string, data: Uint8Array) {
    this.ensureParent(path);
    const f = this.file(path);
    if (!f.exists) f.create({ intermediates: true });
    await f.write(data);
  }

  async *readStream(path: string) {
    yield* readUri(this.uri(path));
  }

  async writeStream(path: string, source: AsyncIterable<Uint8Array>) {
    this.ensureParent(path);
    const tmp = this.file(`${path}.partial`);
    if (tmp.exists) tmp.delete();
    tmp.create({ intermediates: true });
    const handle = tmp.open(FileMode.Truncate);
    try {
      for await (const chunk of source) await handle.writeBytes(chunk);
    } finally {
      handle.close();
    }
    const dest = this.file(path);
    if (dest.exists) dest.delete();
    await tmp.move(dest);
  }

  async exists(path: string) {
    return this.file(path).exists || this.dir(path).exists;
  }

  async size(path: string) {
    return this.file(path).size;
  }

  async list(dir: string) {
    const d = this.dir(dir);
    if (!d.exists) return [];
    return d
      .list()
      .map((e) => e.name)
      .sort();
  }

  async isDirectory(path: string) {
    return this.dir(path).exists && !this.file(path).exists;
  }

  async mkdirp(dir: string) {
    const d = this.dir(dir);
    if (!d.exists) d.create({ intermediates: true, idempotent: true });
  }

  async rename(from: string, to: string) {
    this.ensureParent(to);
    const dest = this.file(to);
    if (dest.exists) dest.delete();
    await this.file(from).move(dest);
  }

  /** Native streaming SHA-256 (fast; JavaScript hashing is slow under Hermes). */
  async sha256(path: string) {
    return (await this.file(path).digest('SHA-256')).toLowerCase();
  }

  async remove(path: string) {
    const f = this.file(path);
    if (f.exists) return f.delete();
    const d = this.dir(path);
    if (d.exists) d.delete();
  }
}
