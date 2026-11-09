/**
 * Photo previews, decrypted into memory only. Nothing readable is written to
 * disk: the image goes to <Image> as a data: URI.
 *
 * - Thumbnails (timeline) use the small preview JPEG that cameras embed in
 *   EXIF, read from the first 128 KB of the file. Small images without one
 *   (e.g. screenshots) are shown whole. Larger ones fall back to an icon.
 * - Full photos (item screen) are loaded whole, one at a time.
 */
import { useEffect, useState } from 'react';
import { type EvidenceItem, joinPath, readExifThumbnail, toBase64 } from '@rt-buddy/core';
import type { Vault } from './vault';

const HEAD_BYTES = 128 * 1024;
/** Images up to this size may be used whole as their own thumbnail. */
const SMALL_IMAGE = 512 * 1024;
/** Above this, the item screen does not load the full photo (memory on cheap phones). */
const MAX_FULL_IMAGE = 25 * 1024 * 1024;
/** Total size of cached thumbnails, in characters of data: URI. */
const CACHE_BUDGET = 12 * 1024 * 1024;

const isImage = (item: EvidenceItem) => (item.kind === 'photo' || item.kind === 'screenshot' || item.kind === 'document') && /^image\//.test(item.original.mediaType);
const isJpeg = (item: EvidenceItem) => /^image\/jpe?g$/.test(item.original.mediaType);

async function readHead(vault: Vault, path: string, n: number): Promise<Uint8Array> {
  const out = new Uint8Array(n);
  let got = 0;
  for await (const chunk of vault.fs.readStream(path)) {
    const take = Math.min(chunk.length, n - got);
    out.set(chunk.subarray(0, take), got);
    got += take;
    if (got >= n) break;
  }
  return out.subarray(0, got);
}

const dataUri = (mediaType: string, bytes: Uint8Array) => `data:${mediaType};base64,${toBase64(bytes)}`;

// Keyed by the file's SHA-256, so it never shows a stale image. Insertion
// order doubles as least-recently-used order.
const thumbs = new Map<string, string | null>();
let cached = 0;

function remember(key: string, uri: string | null) {
  thumbs.delete(key);
  thumbs.set(key, uri);
  cached += uri?.length ?? 0;
  for (const [k, v] of thumbs) {
    if (cached <= CACHE_BUDGET) break;
    thumbs.delete(k);
    cached -= v?.length ?? 0;
  }
}

export async function loadThumbnail(vault: Vault, caseRoot: string, item: EvidenceItem): Promise<string | null> {
  if (!isImage(item)) return null;
  const key = item.original.sha256;
  if (thumbs.has(key)) {
    const hit = thumbs.get(key)!;
    thumbs.delete(key); // move to the most-recently-used end
    thumbs.set(key, hit);
    return hit;
  }
  const path = joinPath(caseRoot, item.original.path);
  let uri: string | null = null;
  if (isJpeg(item)) {
    const preview = readExifThumbnail(await readHead(vault, path, HEAD_BYTES));
    if (preview) uri = dataUri('image/jpeg', preview);
  }
  if (!uri && item.original.size <= SMALL_IMAGE) uri = dataUri(item.original.mediaType, await vault.fs.readFile(path));
  remember(key, uri);
  return uri;
}

export async function loadFullImage(vault: Vault, caseRoot: string, item: EvidenceItem): Promise<string | null> {
  if (!isImage(item) || item.original.size > MAX_FULL_IMAGE) return null;
  return dataUri(item.original.mediaType, await vault.fs.readFile(joinPath(caseRoot, item.original.path)));
}

/** A data: URI for the item's picture, or null while loading or when there is none. */
export function useEvidenceImage(vault: Vault, caseRoot: string, item: EvidenceItem | undefined, size: 'thumb' | 'full'): string | null {
  const key = item ? `${item.original.sha256}:${size}` : '';
  const [state, setState] = useState<{ key: string; uri: string | null }>({ key: '', uri: null });
  useEffect(() => {
    if (!item) return;
    let live = true;
    (size === 'thumb' ? loadThumbnail : loadFullImage)(vault, caseRoot, item).then(
      (uri) => live && setState({ key, uri }),
      () => live && setState({ key, uri: null }), // a preview is never worth an error message
    );
    return () => {
      live = false;
    };
  }, [vault, caseRoot, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state.uri : null;
}
