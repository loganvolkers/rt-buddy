import { createReadStream, createWriteStream } from 'node:fs';
import * as fsp from 'node:fs/promises';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import type { FileSystemPort } from '@rt-buddy/core';

/** FileSystemPort over node:fs. Paths are ordinary OS paths. */
export class NodeFileSystem implements FileSystemPort {
  async readFile(path: string) {
    return new Uint8Array(await fsp.readFile(path));
  }

  async writeFile(path: string, data: Uint8Array) {
    await fsp.mkdir(dirname(path), { recursive: true });
    await fsp.writeFile(path, data);
  }

  async *readStream(path: string) {
    for await (const chunk of createReadStream(path, { highWaterMark: 1 << 20 })) {
      yield new Uint8Array((chunk as Buffer).buffer, (chunk as Buffer).byteOffset, (chunk as Buffer).byteLength);
    }
  }

  async writeStream(path: string, source: AsyncIterable<Uint8Array>) {
    await fsp.mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.partial`;
    await pipeline(Readable.from(source, { objectMode: false }), createWriteStream(tmp));
    await fsp.rename(tmp, path);
  }

  async exists(path: string) {
    try {
      await fsp.access(path);
      return true;
    } catch {
      return false;
    }
  }

  async size(path: string) {
    return (await fsp.stat(path)).size;
  }

  async list(dir: string) {
    try {
      return (await fsp.readdir(dir)).sort();
    } catch {
      return [];
    }
  }

  async isDirectory(path: string) {
    try {
      return (await fsp.stat(path)).isDirectory();
    } catch {
      return false;
    }
  }

  async mkdirp(dir: string) {
    await fsp.mkdir(dir, { recursive: true });
  }

  async rename(from: string, to: string) {
    await fsp.mkdir(dirname(to), { recursive: true });
    await fsp.rename(from, to);
  }

  async remove(path: string) {
    await fsp.rm(path, { recursive: true, force: true });
  }
}

/** HttpFetch over Node's global fetch. */
export const nodeFetch = async (
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: Uint8Array; signal?: AbortSignal },
) => {
  const res = await fetch(url, { method: init.method, headers: init.headers, ...(init.body ? { body: init.body as unknown as BodyInit } : {}), ...(init.signal ? { signal: init.signal } : {}) });
  return { status: res.status, arrayBuffer: () => res.arrayBuffer() };
};
