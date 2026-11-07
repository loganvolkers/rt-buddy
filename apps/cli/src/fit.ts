import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  type CaseSecrets,
  type EvidenceItem,
  type RtbRules,
  addDerivedFile,
  checkSize,
  clearDerived,
  extensionOf,
  formatBytes,
  joinPath,
} from '@rt-buddy/core';
import { NodeFileSystem } from './node-fs';

const run = promisify(execFile);

export async function haveFfmpeg(): Promise<boolean> {
  try {
    await run('ffmpeg', ['-version']);
    await run('ffprobe', ['-version']);
    return true;
  } catch {
    return false;
  }
}

async function durationOf(path: string): Promise<number> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', path]);
  const d = Number(stdout.trim());
  if (!Number.isFinite(d) || d <= 0) throw new Error(`Could not read the duration of ${path}`);
  return d;
}

export interface FitResult {
  item: EvidenceItem;
  action: 'split' | 'compressed' | 'skipped';
  detail: string;
}

/**
 * Make upload-ready copies of an oversized item with ffmpeg.
 * Video and audio are split without re-encoding (no quality loss); photos are
 * re-encoded as JPG at decreasing quality until they fit. The original is
 * never changed.
 */
export async function fitItem(root: string, item: EvidenceItem, rules: RtbRules, secrets: CaseSecrets): Promise<FitResult> {
  const fs = new NodeFileSystem();
  const src = joinPath(root, item.original.path);
  const check = checkSize(item.original, rules);
  if (check.ok) return { item, action: 'skipped', detail: 'already within the limit' };
  const tmp = await mkdtemp(join(tmpdir(), 'rtb-fit-'));
  try {
    if (item.kind === 'video' || item.kind === 'audio') {
      const total = await durationOf(src);
      const ext = extensionOf(item.original.originalName) || (item.kind === 'video' ? '.mp4' : '.m4a');
      // Stream-copy split cuts at keyframes, so parts vary; shrink the target until every part fits.
      for (let margin = 0.9; margin > 0.3; margin -= 0.15) {
        const segment = Math.max(1, Math.floor((total * check.limit * margin) / check.size));
        await rm(tmp, { recursive: true, force: true });
        await mkdir(tmp, { recursive: true });
        await run('ffmpeg', ['-v', 'error', '-i', src, '-map', '0', '-c', 'copy', '-f', 'segment', '-segment_time', String(segment), '-reset_timestamps', '1', join(tmp, `part%03d${ext}`)]);
        const parts = (await readdir(tmp)).sort();
        const sizes = await Promise.all(parts.map(async (p) => (await stat(join(tmp, p))).size));
        if (sizes.every((s) => s <= check.limit)) {
          await clearDerived(fs, root, item.id);
          let start = 0;
          for (let i = 0; i < parts.length; i++) {
            const p = join(tmp, parts[i]!);
            const duration = await durationOf(p);
            await addDerivedFile(
              fs,
              root,
              item.id,
              { source: fs.readStream(p), name: `part${i + 1}of${parts.length}${ext}`, reason: 'split', tool: `ffmpeg -c copy -f segment -segment_time ${segment}`, part: i + 1, partCount: parts.length, startSeconds: Math.round(start), durationSeconds: Math.round(duration) },
              secrets,
            );
            start += duration;
          }
          return { item, action: 'split', detail: `${parts.length} parts of up to ${formatBytes(Math.max(...sizes))}` };
        }
      }
      return { item, action: 'skipped', detail: 'could not split into parts that fit; re-encode it at a lower bitrate first' };
    }
    if (item.kind === 'photo' || item.kind === 'screenshot') {
      for (const [q, maxW] of [[3, 4000], [5, 3000], [8, 2400], [12, 1600]] as const) {
        const out = join(tmp, `compressed-q${q}.jpg`);
        await run('ffmpeg', ['-v', 'error', '-y', '-i', src, '-vf', `scale='min(${maxW},iw)':-2`, '-q:v', String(q), out]);
        const size = (await stat(out)).size;
        if (size <= check.limit) {
          await clearDerived(fs, root, item.id);
          await addDerivedFile(fs, root, item.id, { source: fs.readStream(out), name: 'compressed.jpg', reason: 'compressed', tool: `ffmpeg -vf scale='min(${maxW},iw)':-2 -q:v ${q}` }, secrets);
          return { item, action: 'compressed', detail: `JPG, ${formatBytes(size)}` };
        }
      }
      return { item, action: 'skipped', detail: 'could not compress below the limit' };
    }
    return { item, action: 'skipped', detail: `cannot compress a ${item.kind} automatically; save it in a smaller format and add that instead` };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
