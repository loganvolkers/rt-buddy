import { isVideo } from './model';
import type { RtbRules } from './rules';

export interface SizeCheck {
  ok: boolean;
  limit: number;
  size: number;
  isVideo: boolean;
  /** How many equal parts would fit the limit, with a 5% margin for container overhead. */
  partsNeeded: number;
}

export function uploadLimitFor(ref: { mediaType: string; originalName?: string; path?: string }, rules: RtbRules): number {
  return isVideo(ref) ? rules.upload.maxBytesVideo : rules.upload.maxBytesNonVideo;
}

export function checkSize(ref: { mediaType: string; size: number; originalName?: string; path?: string }, rules: RtbRules): SizeCheck {
  const limit = uploadLimitFor(ref, rules);
  const video = isVideo(ref);
  return {
    ok: ref.size <= limit,
    limit,
    size: ref.size,
    isVideo: video,
    partsNeeded: ref.size <= limit ? 1 : Math.ceil(ref.size / (limit * 0.95)),
  };
}

export function formatBytes(n: number): string {
  if (n < 1000) return `${n} B`;
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)} KB`;
  if (n < 1_000_000_000) return `${(n / 1_000_000).toFixed(1)} MB`;
  return `${(n / 1_000_000_000).toFixed(2)} GB`;
}
