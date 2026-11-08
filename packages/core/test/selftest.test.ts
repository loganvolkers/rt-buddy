import { describe, expect, test } from 'vitest';
import { MemoryFileSystem, runSelfTest } from '../src';

describe('self-test', () => {
  test('passes in Node on an in-memory file system and cleans up', async () => {
    const fs = new MemoryFileSystem();
    const seen: string[] = [];
    const r = await runSelfTest({ fs, scratchDir: '/selftest', sizeMB: 4, scrypt: { N: 2 ** 10, r: 8, p: 1 }, onCheck: (c) => seen.push(c.name) });
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
    expect(r.ok).toBe(true);
    expect(seen).toHaveLength(r.checks.length);
    expect(r.speed.sha256).toBeGreaterThan(0);
    expect(r.engine).toMatch(/^node/);
    expect(await fs.exists('/selftest')).toBe(false);
  }, 120_000);
});
