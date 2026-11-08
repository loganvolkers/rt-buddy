import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { FakeCalendarNetwork, defaultRules } from '@rt-buddy/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const exec = promisify(execFile);
const CLI = resolve(import.meta.dirname, '../dist/rtb.cjs');
const REPO_NODE_MODULES = resolve(import.meta.dirname, '../../../node_modules');
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

let server: Server;
let net: FakeCalendarNetwork;
let calendars: string;
let work: string;

beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), 'rtb-cli-'));
  // A real HTTP server in front of the in-memory calendars.
  let base = '';
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const r = await net.fetch(`${base}${req.url}`, {
      method: req.method as 'GET' | 'POST',
      headers: {},
      ...(chunks.length ? { body: new Uint8Array(Buffer.concat(chunks)) } : {}),
    });
    res.writeHead(r.status);
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  net = new FakeCalendarNetwork([`${base}/a`, `${base}/b`]);
  calendars = `${base}/a,${base}/b`;
});

afterAll(() => server?.close());

async function rtb(args: string[], opts: { expectFail?: boolean } = {}) {
  try {
    const r = await exec('node', [CLI, ...args], {
      cwd: work,
      env: { ...process.env, RTB_PASSPHRASE: 'dog-food passphrase', RTB_CALENDARS: calendars },
    });
    if (opts.expectFail) throw new Error(`expected failure: ${r.stdout}`);
    return r.stdout;
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; code?: number };
    if (opts.expectFail) return `${err.stdout ?? ''}${err.stderr ?? ''}`;
    throw new Error(`rtb ${args.join(' ')} failed (${err.code}):\n${err.stdout}\n${err.stderr}`);
  }
}

const sha = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex');

// Runs everywhere (no ffmpeg, no shell tools), so the OS matrix exercises
// Windows and macOS paths too.
describe('rtb portable flow', () => {
  test('case, add, stamp, upgrade, verify, export, backup, import', async () => {
    const dir = join(work, 'portable');
    const docs = join(work, 'portable-docs');
    execFileSync(process.execPath, ['-e', `require('fs').mkdirSync(${JSON.stringify(docs)},{recursive:true})`]);
    writeFileSync(join(docs, 'Lease agreement.txt'), 'Heat is included in rent.\n');
    writeFileSync(join(docs, 'Repair request.txt'), 'Please fix the heater.\n');
    await rtb(['case', 'new', 'Portable check', '--dir', dir, '--file-number', '910007777']);
    const C = ['-C', dir];
    expect(await rtb([...C, 'add', docs, '--description', 'Text document', '--significance', 'Shows the agreement'])).toContain('Added 2 item(s)');
    expect(await rtb([...C, 'stamp'])).toContain('Stamped 2');
    net.mine();
    expect(await rtb([...C, 'upgrade'])).toContain('Confirmed 2');
    expect((await rtb([...C, 'verify'])).match(/^OK /gm)).toHaveLength(2);
    const out = join(work, 'portable-package');
    await rtb([...C, 'export', '--out', out, '--zip']);
    const files = readdirSync(out);
    expect(files.some((f) => /^01-Lease-agreement-\d{4}-\d{2}-\d{2}\.txt$/.test(f))).toBe(true);
    for (const line of readFileSync(join(out, 'SHA256SUMS'), 'utf8').trim().split('\n')) {
      const [hash, name] = line.split('  ');
      expect(sha(join(out, name!))).toBe(hash);
    }
    expect(existsSync(`${out}.zip`)).toBe(true);
    process.env.RTB_BACKUP_PASSPHRASE = 'portable backup';
    try {
      await rtb([...C, 'case', 'backup', join(work, 'portable.zip')]);
      expect(await rtb(['case', 'import', join(work, 'portable.zip'), '--dir', join(work, 'portable-restored')])).toContain('all files check out');
    } finally {
      delete process.env.RTB_BACKUP_PASSPHRASE;
    }
  });
});

describe.skipIf(!hasFfmpeg)('rtb end to end on a folder of photos', () => {
  test('case new → add → describe → stamp → upgrade → verify → fit → export', async () => {
    // A "folder of my photos": real JPEGs with EXIF dates, plus a video.
    const photos = join(work, 'photos');
    execFileSync('mkdir', ['-p', photos]);
    for (const [name, color] of [['IMG_0001.jpg', 'red'], ['IMG_0002.jpg', 'blue']] as const) {
      execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=640x480`, '-frames:v', '1', join(photos, name)]);
    }
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '12', '-g', '25', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(photos, 'walkthrough.mp4')]);

    const caseDir = join(work, 'my-case');
    const created = await rtb(['case', 'new', 'Heat not working', '--dir', caseDir, '--file-number', '910001234', '--access-code', 'ACCESS-XYZ']);
    expect(created).toContain('Created case');
    const C = ['-C', caseDir];

    const added = await rtb([...C, 'add', photos]);
    expect(added).toMatch(/#1 {2}IMG 0001/);
    expect(added).toMatch(/#3 {2}walkthrough {2}\(video/);
    await rtb([...C, 'note', 'Phone call with landlord', '--text', 'Called on Feb 3 about no heat. Landlord said next week.', '--significance', 'Shows I reported it.']);

    // RTB checks fail until each item is described.
    expect(await rtb([...C, 'check'], { expectFail: true })).toContain('needs a description');
    await rtb([...C, 'describe', '1', '-t', 'Thermostat reading 14 degrees', '--description', 'Thermostat in the living room shows 14 °C.', '--significance', 'Shows the unit was below the required temperature.']);
    await rtb([...C, 'describe', '2', '-t', 'Broken baseboard heater', '--description', 'Bedroom heater cover off, element cold.', '--significance', 'Shows the heater was not repaired.']);
    await rtb([...C, 'describe', '3', '-t', 'Walkthrough video', '--description', 'Walk through every room.', '--significance', 'Shows no working heat.', '-k', '00:05 Cold bedroom heater', '-k', '00:10 Thermostat']);

    // Stamp, then confirm in a fake block.
    expect(await rtb([...C, 'stamp'])).toContain('Stamped 4');
    expect(await rtb([...C, 'upgrade'])).toContain('still pending 4');
    net.mine();
    expect(await rtb([...C, 'upgrade'])).toContain('Confirmed 4');

    const verified = await rtb([...C, 'verify']);
    expect(verified.match(/^OK /gm)).toHaveLength(4);

    // Use a rules file with a tiny video limit so "fit" has to split the video.
    const videoSize = statSync(join(photos, 'walkthrough.mp4')).size;
    const rulesPath = join(work, 'tiny-rules.json');
    writeFileSync(rulesPath, JSON.stringify({ ...defaultRules, upload: { maxBytesNonVideo: 10_000_000, maxBytesVideo: Math.ceil(videoSize / 2.5) } }));
    expect(await rtb([...C, '--rules', rulesPath, 'check'], { expectFail: true })).toContain('the RTB limit is');
    const fit = await rtb([...C, '--rules', rulesPath, 'fit']);
    expect(fit).toMatch(/#3 Walkthrough video: split — \d parts/);
    await rtb([...C, 'stamp']);
    net.mine();
    await rtb([...C, 'upgrade']);
    expect((await rtb([...C, 'verify'])).match(/^OK /gm)).toHaveLength(4);

    // Export with the tiny rules: the video goes in as parts.
    const out = join(work, 'package');
    const exported = await rtb([...C, '--rules', rulesPath, 'export', '--out', out, '--zip']);
    expect(exported).toContain('Package written');
    const files = readdirSync(out).sort();
    expect(files).toEqual(
      expect.arrayContaining([
        '00-Digital-Evidence-Details-Summary.pdf',
        'README.txt',
        'SHA256SUMS',
        'verification',
      ]),
    );
    expect(files.some((f) => /^01-Thermostat-reading-14-degrees-\d{4}-\d{2}-\d{2}\.jpg$/.test(f))).toBe(true);
    expect(files.filter((f) => /^03-Walkthrough-video-.*-part\dof\d\.mp4$/.test(f)).length).toBeGreaterThan(1);
    expect(existsSync(`${out}.zip`)).toBe(true);

    // The originals are byte-identical in the package.
    expect(sha(join(out, files.find((f) => f.startsWith('02-'))!))).toBe(sha(join(photos, 'IMG_0002.jpg')));

    // sha256sum -c works on the package.
    execFileSync('sha256sum', ['-c', '--quiet', 'SHA256SUMS'], { cwd: out });

    // The bundled verifier works with nothing but the EAS SDK installed.
    const v = spawnSync('node', ['verify-eas.mjs'], { cwd: join(out, 'verification'), env: { ...process.env, NODE_PATH: REPO_NODE_MODULES }, encoding: 'utf8' });
    expect(v.stdout).toContain('signed records check out');
    expect(v.status).toBe(0);

    // The access code never appears in the package.
    for (const f of execFileSync('find', [out, '-type', 'f'], { encoding: 'utf8' }).trim().split('\n')) {
      expect(readFileSync(f).includes('ACCESS-XYZ')).toBe(false);
    }

    // Backup and restore (how a case moves between computer and phone).
    process.env.RTB_BACKUP_PASSPHRASE = 'backup passphrase';
    try {
      await rtb([...C, 'case', 'backup', join(work, 'heat.zip')]);
      const restored = await rtb(['case', 'import', join(work, 'heat.zip'), '--dir', join(work, 'restored')]);
      expect(restored).toContain('all files check out');
      expect((await rtb(['-C', join(work, 'restored'), 'list'])).match(/^#\d/gm)).toHaveLength(4);
    } finally {
      delete process.env.RTB_BACKUP_PASSPHRASE;
    }

    // Wrong passphrase is refused.
    const bad = await exec('node', [CLI, ...C, 'add', join(photos, 'IMG_0001.jpg')], { env: { ...process.env, RTB_PASSPHRASE: 'wrong' } }).catch((e) => e);
    expect(String(bad.stderr)).toContain('wrong passphrase');
  });
});
