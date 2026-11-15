/**
 * An in-memory vault for tests and Storybook: encrypted like the real one,
 * with fake OpenTimestamps calendars and "external" files the pickers return.
 */
import {
  DEFAULT_OTS_CONFIG,
  EncryptedFileSystem,
  FakeCalendarNetwork,
  MemoryFileSystem,
  addEvidence,
  addMessage,
  addNote,
  addReminder,
  createCase,
  fromBase64,
  joinPath,
  setStage,
  stampCase,
  unlockCase,
  updateEvidence,
  upgradeCase,
} from '@rt-buddy/core';
import type { ShareableFileSystem, Vault } from '../vault';
import { MOULD_JPEG_BASE64, THERMOSTAT_JPEG_BASE64 } from './fixtures/photos';

export class MemoryShareFs extends MemoryFileSystem implements ShareableFileSystem {
  uri(path: string) {
    return `memory://${path}`;
  }
}

export const TEST_CALENDARS = ['https://cal-a.test', 'https://cal-b.test'];

export function createMemoryVault() {
  const key = new Uint8Array(32).map((_, i) => i + 1);
  const disk = new MemoryFileSystem();
  const external = new MemoryFileSystem();
  const net = new FakeCalendarNetwork(TEST_CALENDARS);
  const discarded: string[] = [];
  const sweeps = { count: 0 };
  const vault: Vault = {
    fs: new EncryptedFileSystem(disk, key),
    key,
    exports: new MemoryShareFs(),
    fetch: net.fetch,
    ots: { ...DEFAULT_OTS_CONFIG, calendars: TEST_CALENDARS, upgradeWhitelist: TEST_CALENDARS },
    readExternal: (uri) => external.readStream(uri.replace('file://', '')),
    readExternalHead: async (uri) => (await external.readFile(uri.replace('file://', ''))).subarray(0, 256 * 1024),
    discardExternal: (uri) => {
      discarded.push(uri);
    },
    sweepSharedCache: () => {
      sweeps.count++;
    },
  };
  return { vault, disk, external, net, discarded, sweeps };
}

async function* jpeg(base64: string) {
  yield fromBase64(base64);
}

async function* bytes(n: number, seed: number) {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = (i * seed + 13) & 0xff;
  yield b;
}

export interface SeededCase {
  vault: Vault;
  caseId: string;
  itemIds: string[];
}

/**
 * A case in a realistic, mixed state: one item confirmed in a (fake) Bitcoin
 * block, one pending, one not timestamped and missing details.
 */
export async function seedTimelineCase(): Promise<SeededCase> {
  const { vault, net } = createMemoryVault();
  const caseId = 'c-demo00000001';
  const root = joinPath('/cases', caseId);
  await createCase(vault.fs, root, { title: 'Heat not working', rtbFileNumber: '910001234', disputeAccessCode: 'DEMO-CODE' }, { key: vault.key });
  const secrets = await unlockCase(vault.fs, root, { key: vault.key });
  const note = await addNote(
    vault.fs,
    root,
    { title: 'Call with landlord', text: 'Called about no heat. Landlord said it would be fixed next week.', significance: 'Shows I reported the problem.', capturedAt: '2024-01-15T18:30:00Z' },
    secrets,
  );
  await stampCase(vault.fs, root, vault.fetch, vault.ots);
  net.mine();
  await upgradeCase(vault.fs, root, vault.fetch, vault.ots);
  const photo = await addEvidence(
    vault.fs,
    root,
    { source: jpeg(THERMOSTAT_JPEG_BASE64), originalName: 'IMG_0042.jpg', title: 'Thermostat at 14 degrees', description: 'Living room thermostat shows 14 °C at 8 pm.', significance: 'The unit was below a reasonable temperature.', capturedAt: '2024-01-16T04:00:00Z' },
    secrets,
  );
  await stampCase(vault.fs, root, vault.fetch, vault.ots);
  const audio = await addEvidence(
    vault.fs,
    root,
    { source: bytes(900_000, 3), originalName: 'recording-20240117.m4a', kind: 'audio', title: 'Radiator noise', capturedAt: '2024-01-17T06:10:00Z', keyPoints: [{ at: '00:42', note: 'Radiator bangs, then stops' }] },
    secrets,
  );
  await updateEvidence(vault.fs, root, audio.id, { description: 'Bedroom radiator banging at night.' });
  return { vault, caseId, itemIds: [note.id, photo.id, audio.id] };
}

/** A case just created, with no evidence yet. */
export async function seedEmptyCase(): Promise<SeededCase> {
  const { vault } = createMemoryVault();
  const caseId = 'c-demo00000002';
  await createCase(vault.fs, joinPath('/cases', caseId), { title: 'Deposit not returned' }, { key: vault.key });
  return { vault, caseId, itemIds: [] };
}

/** Every item described and confirmed: the case is ready to export. */
export async function seedReadyCase(): Promise<SeededCase> {
  const { vault, net } = createMemoryVault();
  const caseId = 'c-demo00000003';
  const root = joinPath('/cases', caseId);
  await createCase(vault.fs, root, { title: 'Mould in bathroom', rtbFileNumber: '910005678' }, { key: vault.key });
  const secrets = await unlockCase(vault.fs, root, { key: vault.key });
  const a = await addEvidence(
    vault.fs,
    root,
    { source: jpeg(MOULD_JPEG_BASE64), originalName: 'IMG_0101.jpg', title: 'Mould above shower', description: 'Black mould on the ceiling above the shower.', significance: 'Shows the problem I reported in March.', capturedAt: '2024-02-03T19:20:00Z' },
    secrets,
  );
  const b = await addNote(
    vault.fs,
    root,
    { title: 'Email to landlord', text: 'Sent photos and asked for repair.', significance: 'Shows I asked for the repair in writing.', capturedAt: '2024-02-04T17:05:00Z' },
    secrets,
  );
  await stampCase(vault.fs, root, vault.fetch, vault.ots);
  net.mine();
  await upgradeCase(vault.fs, root, vault.fetch, vault.ots);
  return { vault, caseId, itemIds: [a.id, b.id] };
}

/** A problem in progress: tenancy details filled in, a TRAC letter sent, a reply, and a check-in due. */
export async function seedIssueCase(opts: { type?: string; stage?: 'reported' | 'final-notice' } = {}): Promise<SeededCase> {
  const { vault } = createMemoryVault();
  const caseId = 'c-demo00000004';
  const root = joinPath('/cases', caseId);
  await createCase(
    vault.fs,
    root,
    {
      title: 'Bathroom sink leaking',
      issueType: opts.type ?? 'repair',
      issueDetail: 'The bathroom sink leaks under the cabinet and the floor is getting soft.',
      tenancy: {
        tenantName: 'Sam Tenant',
        tenantAddress: '101-123 Example St, Vancouver, BC V5V 0A0',
        landlordName: 'Pat Landlord',
        landlordAddress: '9 Sample Ave, Vancouver, BC V6V 0B0',
        landlordEmail: 'landlord@example.test',
      },
    },
    { key: vault.key },
  );
  const secrets = await unlockCase(vault.fs, root, { key: vault.key });
  const photo = await addEvidence(
    vault.fs,
    root,
    { source: jpeg(MOULD_JPEG_BASE64), originalName: 'IMG_0201.jpg', title: 'Water under the sink', description: 'Water pooled in the cabinet under the bathroom sink.', significance: 'Shows the leak I reported.', capturedAt: '2024-02-10T18:00:00Z' },
    secrets,
  );
  const sent = await addMessage(
    vault.fs,
    root,
    { direction: 'to-landlord', channel: 'email', at: '2024-02-10T19:00:00Z', subject: 'Repair request: Bathroom sink leaking', text: 'This letter serves as a written request for the following repair(s): the bathroom sink leaks under the cabinet.', templateId: 'trac-repairs-and-maintenance', status: 'sent' },
    secrets,
  );
  const reply = await addMessage(vault.fs, root, { direction: 'from-landlord', channel: 'text', at: '2024-02-12T17:30:00Z', text: 'Thanks, I will send a plumber next week.' }, secrets);
  await addReminder(vault.fs, root, { due: '2024-02-28T17:00:00Z', label: 'Check in: has your landlord replied about “Bathroom sink leaking”?' });
  if (opts.stage) await setStage(vault.fs, root, opts.stage, '2024-02-29T17:00:00Z');
  return { vault, caseId, itemIds: [photo.id, sent.id, reply.id] };
}
