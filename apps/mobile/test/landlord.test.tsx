import { act, screen, userEvent, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { Linking, Share } from 'react-native';
import { type CaseManifest, loadCase, readText, unlockCase, verifyCase } from '@rt-buddy/core';
import { CASES_DIR } from '../src/vault';
import { makeTestVault, nav, renderApp } from './harness';
import { seedIssueCase } from '../src/testing/memory-vault';

const user = userEvent.setup({ advanceTimers: undefined });
const incoming = (Sharing as unknown as { __incoming: { payloads: unknown[]; resolved: unknown[] } }).__incoming;

async function onlyCase(vault: ReturnType<typeof makeTestVault>['vault']): Promise<{ root: string; m: CaseManifest }> {
  const [id] = await vault.fs.list(CASES_DIR);
  const root = `${CASES_DIR}/${id}`;
  return { root, m: await loadCase(vault.fs, root) };
}

async function startProblem(type: string, title: string, detail = '') {
  await user.press(await screen.findByRole('button', { name: "Something's wrong" }));
  await user.press(await screen.findByRole('radio', { name: type }));
  expect(screen.getByRole('radio', { name: type })).toBeChecked();
  await user.type(screen.getByLabelText('Name for this problem'), title);
  if (detail) await user.type(screen.getByLabelText('What is happening? (optional)'), detail);
  await user.press(screen.getByRole('button', { name: 'Start' }));
  await screen.findByText('Add evidence');
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  incoming.payloads = [];
  incoming.resolved = [];
});
afterEach(() => jest.restoreAllMocks());

describe('starting from a problem', () => {
  test("Something's wrong → TRAC repair letter → email → logged, signed, and a check-in set", async () => {
    const { vault } = makeTestVault();
    await renderApp(vault);
    await startProblem('Something needs repair', 'Bathroom sink leaking', 'The bathroom sink leaks under the cabinet.');

    expect(screen.getByText('Tell your landlord in writing')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Tell your landlord' }));

    // The TRAC letter, with attribution and TRAC's disclaimer.
    expect(await screen.findByText(/Wording from TRAC's template letter “Repairs and Maintenance”/)).toBeOnTheScreen();
    expect(screen.getByText(/TRAC is not responsible/)).toBeOnTheScreen();

    // Tenancy details, once.
    await user.press(screen.getByRole('button', { name: 'Add your tenancy details' }));
    await user.type(await screen.findByLabelText('Your name'), 'Sam Tenant');
    await user.type(screen.getByLabelText('Your address'), '101-123 Example St, Vancouver');
    await user.type(screen.getByLabelText("Landlord's name"), 'Pat Landlord');
    await user.type(screen.getByLabelText("Landlord's address"), '9 Sample Ave, Vancouver');
    await user.type(screen.getByLabelText("Landlord's email (optional)"), 'landlord@example.test');
    await user.press(screen.getByRole('button', { name: 'Save details' }));

    // Back on the letter: names and the problem are filled in.
    await waitFor(() => expect(screen.getByLabelText(/^Letter preview: /)).toHaveProp('accessibilityLabel', expect.stringContaining('Dear Pat Landlord,')));
    const preview = screen.getByLabelText(/^Letter preview: /).props.accessibilityLabel as string;
    expect(preview).toContain('This letter serves as a written request for the following repair(s):');
    expect(preview).toContain('The bathroom sink leaks under the cabinet.');
    expect(preview).toContain("Tenant's Name: Sam Tenant");
    expect(screen.queryByText(/Still to fill in/)).toBeNull();

    await user.press(screen.getByRole('button', { name: 'Send by email' }));
    await waitFor(() => expect(Linking.openURL).toHaveBeenCalled());
    const url = (Linking.openURL as jest.Mock).mock.calls[0][0] as string;
    expect(url).toMatch(/^mailto:landlord%40example\.test\?subject=Repair%20request%3A%20Bathroom%20sink%20leaking&body=/);

    // The case now knows the landlord was told, and asks whether it went out.
    expect(await screen.findByText('TOLD THE LANDLORD IN WRITING')).toBeOnTheScreen();
    expect(screen.getByText(/Did your email “Repairs and Maintenance \(email\)” go out\?/)).toBeOnTheScreen();
    expect(screen.getByText(/Next check-in: .* A reminder, not a legal deadline\./)).toBeOnTheScreen();

    const { root, m } = await onlyCase(vault);
    expect(m.issue).toMatchObject({ type: 'repair', stage: 'reported' });
    expect(m.issue!.reminders).toHaveLength(1);
    const msg = m.items.find((i) => i.kind === 'message')!;
    expect(msg.correspondence).toMatchObject({ direction: 'to-landlord', channel: 'email', status: 'draft-sent', template: { id: 'trac-repairs-and-maintenance' } });
    expect(await readText(vault.fs, `${root}/${msg.original.path}`)).toContain('Dear Pat Landlord,');
    expect((await unlockCase(vault.fs, root, { key: vault.key })).tenancy).toMatchObject({ tenantName: 'Sam Tenant', landlordEmail: 'landlord@example.test' });

    await user.press(screen.getByRole('button', { name: 'Yes, it was sent' }));
    await waitFor(async () => expect((await onlyCase(vault)).m.items[0]!.correspondence!.status).toBe('sent'));
    expect((await verifyCase(vault.fs, root)).every((r) => r.ok)).toBe(true);
  });

  test('a second problem reuses the tenancy details', async () => {
    const { vault } = makeTestVault();
    await renderApp(vault);
    await startProblem('Bedbugs, mice or other pests', 'Mice in the kitchen');
    await user.press(screen.getByRole('button', { name: 'Your tenancy details' }));
    await user.type(await screen.findByLabelText('Your name'), 'Sam Tenant');
    await user.press(screen.getByRole('button', { name: 'Save details' }));
    await screen.findByText('Add evidence');
    // Back to the list and start another.
    await act(async () => nav.navigate('Cases'));
    await startProblem('Noise, disturbance or harassment', 'Noise upstairs');
    const ids = await vault.fs.list(CASES_DIR);
    expect(ids).toHaveLength(2);
    for (const id of ids) expect((await unlockCase(vault.fs, `${CASES_DIR}/${id}`, { key: vault.key })).tenancy?.tenantName).toBe('Sam Tenant');
  });

  test('a formal notice offers only lawful delivery methods and says when it counts as received', async () => {
    const { vault } = makeTestVault();
    await renderApp(vault);
    await startProblem('Something needs repair', 'Broken stove');
    await user.press(screen.getByRole('button', { name: 'Write to your landlord' }));
    await user.press(await screen.findByRole('button', { name: 'Use letter: Notice: I intend to apply for dispute resolution' }));
    expect(await screen.findByText(/This is a formal notice/)).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Registered mail' })).toBeOnTheScreen();
    expect(screen.queryByRole('radio', { name: /Email to an address/ })).toBeNull();
    expect(screen.getByText(/Email: Only if the landlord gave this email address for service/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Send as a text message' })).toBeNull();
    await user.press(screen.getByRole('radio', { name: "Attached to the landlord's door" }));
    expect(screen.getByText(/Counts as received on/)).toBeOnTheScreen();
  });
});

describe('logging the conversation', () => {
  test('a reply from the landlord and a phone call appear in the timeline', async () => {
    const { vault } = makeTestVault();
    await renderApp(vault);
    await startProblem('Something needs repair', 'Heater broken');

    await user.press(screen.getByRole('button', { name: 'Log a message' }));
    const when = await screen.findByLabelText('When was it sent?');
    await user.clear(when);
    await user.type(when, '2026-11-14 15:05');
    await user.type(screen.getByLabelText('Message'), 'I will send someone next week.');
    await user.press(screen.getByRole('button', { name: 'Save message' }));
    expect(await screen.findByText(/Evidence #1/)).toBeOnTheScreen();

    const { root, m } = await onlyCase(vault);
    expect(m.items[0]).toMatchObject({ kind: 'message', title: 'Text message from landlord', correspondence: { direction: 'from-landlord', channel: 'text', status: 'received' } });
    expect(new Date(m.items[0]!.correspondence!.at).getHours()).toBe(15);
    expect(await readText(vault.fs, `${root}/${m.items[0]!.original.path}`)).toContain('I will send someone next week.');
  });

  test('bad dates are caught before saving', async () => {
    const { vault } = makeTestVault();
    await renderApp(vault);
    await startProblem('Something needs repair', 'Heater broken');
    await user.press(screen.getByRole('button', { name: 'Log a phone call' }));
    const when = await screen.findByLabelText('When was the call?');
    await user.clear(when);
    await user.type(when, 'yesterday');
    await user.press(screen.getByRole('button', { name: 'Save call' }));
    expect(await screen.findByText(/Write the date and time like/)).toBeOnTheScreen();
  });

  test('emergency: calls to the emergency contact are counted toward the two the Act asks for', async () => {
    const { vault } = makeTestVault();
    await renderApp(vault);
    await startProblem('Emergency repair', 'Ceiling leaking');
    expect(screen.getByText(/0 of 2 emergency calls logged/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Log a call to the emergency contact' }));
    expect(await screen.findByText(/Logged so far: 0 of 2/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Save call' }));
    expect(await screen.findByText(/Evidence #1/)).toBeOnTheScreen();
    const { m } = await onlyCase(vault);
    expect(m.items[0]).toMatchObject({ kind: 'call', correspondence: { emergencyContact: true, status: 'call-unanswered' } });
  });
});

describe('sharing into RT Buddy', () => {
  test('a screenshot and a message shared from another app go into a new problem, and the cache copy is deleted', async () => {
    const { vault, external, discarded } = makeTestVault();
    await external.writeFile('/cache/expo-sharing/a/Screenshot_20261114-093012.png', new Uint8Array(3000).fill(7));
    incoming.payloads = [{ value: 'file:///cache/expo-sharing/a/Screenshot_20261114-093012.png', shareType: 'image' }, { value: 'No, I am not fixing that.', shareType: 'text' }];
    incoming.resolved = [
      { value: 'file:///cache/expo-sharing/a/Screenshot_20261114-093012.png', shareType: 'image', contentUri: 'file:///cache/expo-sharing/a/Screenshot_20261114-093012.png', contentType: 'image', contentMimeType: 'image/png', originalName: 'Screenshot_20261114-093012.png', contentSize: 3000 },
      { value: 'No, I am not fixing that.', shareType: 'text', contentUri: null, contentType: 'text', contentMimeType: 'text/plain', originalName: null, contentSize: null },
    ];
    await renderApp(vault);
    expect(await screen.findByText('Add to RT Buddy')).toBeOnTheScreen();
    expect(screen.getByText('1 file and 1 message')).toBeOnTheScreen();
    // The time comes from the screenshot's file name.
    expect(screen.getByLabelText('When was it sent?')).toHaveProp('value', '2026-11-14 09:30');
    await user.type(screen.getByLabelText('Name for this problem'), 'Landlord refuses repair');
    await user.press(screen.getByRole('button', { name: 'Save to RT Buddy' }));
    expect(await screen.findByText('Add evidence')).toBeOnTheScreen();

    expect(Sharing.clearSharedPayloads).toHaveBeenCalled();
    expect(discarded).toEqual(['file:///cache/expo-sharing/a/Screenshot_20261114-093012.png']);
    const { m } = await onlyCase(vault);
    expect(m.title).toBe('Landlord refuses repair');
    expect(m.items.map((i) => [i.kind, i.correspondence?.direction])).toEqual([
      ['screenshot', 'from-landlord'],
      ['message', 'from-landlord'],
    ]);
  });

  test("Don't save clears the shared copies", async () => {
    const { vault } = makeTestVault();
    incoming.payloads = [{ value: 'hello', shareType: 'text' }];
    incoming.resolved = [{ value: 'hello', shareType: 'text', contentUri: null, contentType: 'text', contentMimeType: 'text/plain', originalName: null, contentSize: null }];
    await renderApp(vault);
    await user.press(await screen.findByRole('button', { name: "Don't save" }));
    expect(Sharing.clearSharedPayloads).toHaveBeenCalled();
    expect(await screen.findByText('Your cases')).toBeOnTheScreen();
    expect(await vault.fs.list(CASES_DIR)).toHaveLength(0);
  });

  test('proof that a message was sent can be added from a screenshot', async () => {
    const { vault, external } = makeTestVault();
    await renderApp(vault);
    await startProblem('Something needs repair', 'Window broken', 'The bedroom window does not close.');
    await user.press(screen.getByRole('button', { name: 'Tell your landlord' }));
    await user.press(await screen.findByRole('button', { name: 'Send as a text message' }));
    // Required fields are missing: the tenant is told which.
    expect(await screen.findByText(/^Fill in: /)).toBeOnTheScreen();
    expect(Linking.openURL).not.toHaveBeenCalled();
    await user.press(screen.getByRole('radio', { name: 'Short text message' }));
    await user.press(screen.getByRole('button', { name: 'Add your tenancy details' }));
    await user.type(await screen.findByLabelText('Your name'), 'Sam');
    await user.type(screen.getByLabelText('Your address'), '1 Main St');
    await user.type(screen.getByLabelText("Landlord's name"), 'Pat');
    await user.type(screen.getByLabelText("Landlord's address"), '2 Side St');
    await user.press(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() => expect(screen.queryByText(/Still to fill in/)).toBeNull());
    await user.press(screen.getByRole('button', { name: 'Send as a text message' }));
    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledWith(expect.stringMatching(/^smsto:\?body=Hi%20Pat%2C/)));

    await external.writeFile('/cache/ImagePicker/sent.png', new Uint8Array(100).fill(1));
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///cache/ImagePicker/sent.png', fileName: 'sent.png', mimeType: 'image/png' }] });
    await user.press(await screen.findByRole('button', { name: 'Add a screenshot as proof' }));
    expect(await screen.findByText('Proof added.')).toBeOnTheScreen();
    const { m } = await onlyCase(vault);
    const sent = m.items.find((i) => i.kind === 'message')!;
    const proof = m.items.find((i) => i.kind === 'screenshot')!;
    expect(sent.correspondence!.status).toBe('sent');
    expect(proof.correspondence).toMatchObject({ proofOf: sent.id, direction: 'to-landlord' });
    expect(screen.queryByText(/go out\?/)).toBeNull();
  });
});

describe('formal notices and later stages', () => {
  test('a final notice printed for delivery: PDF to the share sheet, with the delivery date and deemed receipt recorded', async () => {
    const seed = await seedIssueCase();
    await renderApp(seed.vault);
    await user.press(await screen.findByRole('button', { name: 'Open case Bathroom sink leaking' }));
    await user.press(await screen.findByRole('button', { name: 'Write to your landlord' }));
    await user.press(await screen.findByRole('button', { name: 'Use letter: Notice: I intend to apply for dispute resolution' }));
    await user.press(await screen.findByRole('radio', { name: "Attached to the landlord's door" }));
    const when = screen.getByLabelText('When will you deliver it?');
    await user.clear(when);
    await user.type(when, '2026-11-20 12:00');
    expect(await screen.findByText(/Counts as received on November 23, 2026/)).toBeOnTheScreen();
    const preview = screen.getByLabelText(/^Letter preview: /).props.accessibilityLabel as string;
    expect(preview).toContain('I am giving you this letter by attaching it to your door on November 20, 2026.');
    expect(preview).toContain('I first asked you in writing to correct it on February 10, 2024.');

    await user.press(screen.getByRole('button', { name: 'Print or deliver it myself' }));
    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalledWith(expect.stringMatching(/\.pdf$/), expect.objectContaining({ mimeType: 'application/pdf' })));
    expect(Linking.openURL).not.toHaveBeenCalled();
    await screen.findByText('FINAL NOTICE GIVEN');
    const m = await loadCase(seed.vault.fs, `${CASES_DIR}/${seed.caseId}`);
    const notice = m.items.find((i) => i.correspondence?.template?.id === 'rtb-final-notice')!;
    expect(notice.correspondence).toMatchObject({ channel: 'letter', serviceMethod: 'door', status: 'draft-sent' });
    const at = new Date(notice.correspondence!.at);
    expect([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours()]).toEqual([2026, 10, 20, 12]);
    expect(Date.parse(notice.correspondence!.deemedReceivedAt!) - at.getTime()).toBe(3 * 86_400_000);
  });

  test('if no email app answers, the share sheet is offered instead', async () => {
    const seed = await seedIssueCase();
    (Linking.openURL as jest.Mock).mockRejectedValueOnce(new Error('No activity found'));
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await renderApp(seed.vault);
    await user.press(await screen.findByRole('button', { name: 'Open case Bathroom sink leaking' }));
    await user.press(await screen.findByRole('button', { name: 'Send a follow-up' }));
    await user.press(await screen.findByRole('button', { name: 'Send by email' }));
    await waitFor(() => expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: 'Follow-up: Bathroom sink leaking', message: expect.stringContaining('I am following up on my written request of February 10, 2024') })));
    expect(await screen.findByText('FOLLOWED UP')).toBeOnTheScreen();
  });

  test('"It has been fixed" sends a confirmation, resolves the problem and clears check-ins; it can be reopened', async () => {
    const seed = await seedIssueCase();
    await renderApp(seed.vault);
    await user.press(await screen.findByRole('button', { name: 'Open case Bathroom sink leaking' }));
    await user.press(await screen.findByRole('button', { name: 'It has been fixed' }));
    await user.press(await screen.findByRole('button', { name: 'Send by email' }));
    expect(await screen.findByText('RESOLVED')).toBeOnTheScreen();
    let m = await loadCase(seed.vault.fs, `${CASES_DIR}/${seed.caseId}`);
    expect(m.issue!.stage).toBe('resolved');
    expect(m.issue!.reminders.every((r) => r.done)).toBe(true);
    expect(screen.queryByText(/⏰/)).toBeNull();
    await user.press(screen.getByRole('button', { name: 'It came back: reopen' }));
    await waitFor(async () => expect((await loadCase(seed.vault.fs, `${CASES_DIR}/${seed.caseId}`)).issue!.stage).toBe('reported'));
    m = await loadCase(seed.vault.fs, `${CASES_DIR}/${seed.caseId}`);
    expect(m.issue!.stageHistory.map((s) => s.stage)).toEqual(['capture', 'reported', 'resolved', 'reported']);
  });

  test('after the final notice: applied, then served, then the evidence package', async () => {
    const seed = await seedIssueCase({ stage: 'final-notice' });
    await renderApp(seed.vault);
    await user.press(await screen.findByRole('button', { name: 'Open case Bathroom sink leaking' }));
    expect(await screen.findByText(/Keep paying your full rent/)).toBeOnTheScreen();
    expect(screen.getByText(/604-255-0546/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'I have applied to the RTB' }));
    expect(await screen.findByText('Serve the Notice of Dispute Resolution Proceeding')).toBeOnTheScreen();
    expect(screen.getByText(/within 3 days .*\(1 day for an expedited hearing\).*RTB-55/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'I have served it' }));
    expect(await screen.findByText(/at least 14 days before the hearing/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Make the evidence package' }));
    expect(await screen.findByText('Evidence package')).toBeOnTheScreen();
  });

  test('a due check-in shows on the case list and the case, and Done clears it', async () => {
    const seed = await seedIssueCase();
    await renderApp(seed.vault);
    expect(await screen.findByText('⏰ Check in with your landlord today')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Open case Bathroom sink leaking' }));
    await user.press(await screen.findByRole('button', { name: 'Done' }));
    await waitFor(async () => expect((await loadCase(seed.vault.fs, `${CASES_DIR}/${seed.caseId}`)).issue!.reminders[0]!.done).toBe(true));
    expect(screen.queryByText(/⏰ Check in:/)).toBeNull();
  });
});

describe('sharing, more cases', () => {
  const text = (value: string, shareType = 'text', extra: object = {}) => ({ value, shareType, contentUri: null, contentType: 'text', contentMimeType: 'text/plain', originalName: null, contentSize: null, ...extra });

  test('into an existing problem; WhatsApp exports are recognised', async () => {
    const seed = await seedIssueCase();
    const chat = '[2026-11-14, 9:30:12] Pat Landlord: The plumber is booked for Tuesday.';
    incoming.payloads = [{ value: chat, shareType: 'text' }];
    incoming.resolved = [text(chat)];
    await renderApp(seed.vault);
    expect(await screen.findByText('Add to RT Buddy')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'WhatsApp' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Bathroom sink leaking' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Text' })).not.toBeChecked();
    await user.press(screen.getByRole('button', { name: 'Save to RT Buddy' }));
    expect(await screen.findByText('Add evidence')).toBeOnTheScreen();
    const m = await loadCase(seed.vault.fs, `${CASES_DIR}/${seed.caseId}`);
    expect(m.items.at(-1)).toMatchObject({ kind: 'message', correspondence: { channel: 'whatsapp', direction: 'from-landlord' } });
    expect(await seed.vault.fs.list(CASES_DIR)).toHaveLength(1);
  });

  test('a shared web link comes with a warning that links alone are not evidence', async () => {
    const { vault } = makeTestVault();
    incoming.payloads = [{ value: 'https://example.test/listing', shareType: 'url' }];
    incoming.resolved = [text('https://example.test/listing', 'url', { contentType: 'website', contentUri: 'https://example.test/listing' })];
    await renderApp(vault);
    expect(await screen.findByText(/A web link on its own is not accepted as RTB evidence/)).toBeOnTheScreen();
  });

  test('if saving stops part-way, Save again adds only the rest, into the same new case', async () => {
    const { vault, external } = makeTestVault();
    await external.writeFile('/cache/expo-sharing/a/one.png', new Uint8Array(50).fill(1));
    const file = (name: string) => ({ value: `file:///cache/expo-sharing/a/${name}`, shareType: 'image', contentUri: `file:///cache/expo-sharing/a/${name}`, contentType: 'image', contentMimeType: 'image/png', originalName: name, contentSize: 50 });
    incoming.payloads = [{ value: 'one' }, { value: 'two' }];
    incoming.resolved = [file('one.png'), file('two.png')];
    await renderApp(vault);
    await user.type(await screen.findByLabelText('Name for this problem'), 'Shared twice');
    await user.press(screen.getByRole('button', { name: 'Save to RT Buddy' }));
    expect(await screen.findByText(/1 item was saved; Save again adds the rest\./)).toBeOnTheScreen();
    await external.writeFile('/cache/expo-sharing/a/two.png', new Uint8Array(50).fill(2));
    await user.press(screen.getByRole('button', { name: 'Save to RT Buddy' }));
    expect(await screen.findByText('Add evidence')).toBeOnTheScreen();
    const ids = await vault.fs.list(CASES_DIR);
    expect(ids).toHaveLength(1);
    expect((await loadCase(vault.fs, `${CASES_DIR}/${ids[0]}`)).items.map((i) => i.original.originalName)).toEqual(['one.png', 'two.png']);
  });

  test('leftover shared files are swept at start-up', async () => {
    const a = makeTestVault();
    await renderApp(a.vault);
    await screen.findByText('Your cases');
    expect(a.sweeps.count).toBe(1);
  });

  test('nothing is swept while something is being shared', async () => {
    const b = makeTestVault();
    incoming.payloads = [{ value: 'hi', shareType: 'text' }];
    incoming.resolved = [text('hi')];
    await renderApp(b.vault);
    await screen.findByText('Add to RT Buddy');
    expect(b.sweeps.count).toBe(0);
  });

  test('a message time in the future is refused', async () => {
    const { vault } = makeTestVault();
    await renderApp(vault);
    await startProblem('Something needs repair', 'Heater broken');
    await user.press(screen.getByRole('button', { name: 'Log a message' }));
    const when = await screen.findByLabelText('When was it sent?');
    await user.clear(when);
    await user.type(when, '2099-01-01 10:00');
    await user.type(screen.getByLabelText('Message'), 'Hello');
    await user.press(screen.getByRole('button', { name: 'Save message' }));
    expect(await screen.findByText('That time is in the future. Check the date and time.')).toBeOnTheScreen();
  });
});
