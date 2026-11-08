import { screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { Keyboard } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { CASES_DIR } from '../src/vault';
import { fromBase64, listFilesRecursive, loadCase, readExifThumbnail, unlockCase, verifyCase } from '@rt-buddy/core';
import { loadThumbnail } from '../src/images';
import { THERMOSTAT_JPEG_BASE64 } from '../src/testing/fixtures/photos';
import { goBack, makeTestVault, renderApp } from './harness';

const user = userEvent.setup({ advanceTimers: undefined });

async function newCase(title: string, fileNumber = '910001234', accessCode = 'SECRET-77') {
  await user.press(await screen.findByRole('button', { name: 'Start a new case' }));
  await user.type(screen.getByLabelText('Name for this case'), title);
  await user.type(screen.getByLabelText('RTB file number (optional)'), fileNumber);
  await user.type(screen.getByLabelText('Dispute access code (optional)'), accessCode);
  await user.press(screen.getByRole('button', { name: 'Create case' }));
  await screen.findByText('Add evidence');
}

async function addNote(title: string, text: string, why: string) {
  await user.press(screen.getByRole('button', { name: 'Write a note' }));
  await user.type(screen.getByLabelText('Title'), title);
  await user.type(screen.getByLabelText('Note'), text);
  await user.type(screen.getByLabelText('Why it matters'), why);
  await user.press(screen.getByRole('button', { name: 'Save note' }));
  await screen.findByText(/Evidence #\d+/);
}

describe('RT Buddy app', () => {
  test('first run shows an empty case list with privacy wording', async () => {
    const { vault } = makeTestVault();
    await renderApp(vault);
    expect(await screen.findByText(/No cases yet/)).toBeOnTheScreen();
    expect(screen.getByText(/Everything stays on this phone/)).toBeOnTheScreen();
    expect(screen.getByText('Your cases')).toBeOnTheScreen(); // the Maestro self-test waits for it
  });

  test('create a case, add a note, stamp, confirm, verify — all encrypted at rest', async () => {
    const { vault, disk, net } = makeTestVault();
    await renderApp(vault);
    await newCase('Heat not working');
    await addNote('Call with landlord', 'Landlord said the heat would be fixed next week.', 'Shows I reported it');

    // Back to the case: the timeline shows the note, not yet stamped.
    await goBack();
    expect(await screen.findByText(/Call with landlord/)).toBeOnTheScreen();
    expect(screen.getByLabelText('Not timestamped yet')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Timestamp now' }));
    expect(await screen.findByText(/Timestamped 1 item/)).toBeOnTheScreen();
    expect(screen.getByLabelText('Timestamp pending')).toBeOnTheScreen();
    // Only 32-byte digests went to the calendars.
    expect(net.requests.every((r) => r.method === 'POST' && r.body?.length === 32)).toBe(true);

    net.mine();
    await user.press(screen.getByRole('button', { name: 'Check for Bitcoin confirmations' }));
    expect(await screen.findByText(/1 newly confirmed/)).toBeOnTheScreen();
    expect(screen.getByLabelText('Timestamp confirmed')).toBeOnTheScreen();

    // On "disk", nothing readable: titles, notes and RTB details are all ciphertext.
    const ids = await vault.fs.list(CASES_DIR);
    expect(ids).toHaveLength(1);
    for (const [path, bytes] of disk.files) {
      const text = Buffer.from(bytes).toString('latin1');
      for (const secret of ['Heat not working', 'Landlord said', '910001234', 'SECRET-77']) expect({ path, leaked: text.includes(secret) }).toEqual({ path, leaked: false });
    }
    const root = `${CASES_DIR}/${ids[0]}`;
    expect((await verifyCase(vault.fs, root)).every((r) => r.ok)).toBe(true);
    expect(await unlockCase(vault.fs, root, { key: vault.key })).toMatchObject({ rtbFileNumber: '910001234', disputeAccessCode: 'SECRET-77' });
  });

  test('saving closes the keyboard, so Android Back leaves the screen in one press', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    const { vault } = makeTestVault();
    await renderApp(vault);
    await newCase('Heat not working');
    dismiss.mockClear();
    await addNote('Call with landlord', 'Landlord said the heat would be fixed next week.', 'Shows I reported it');
    expect(dismiss).toHaveBeenCalled();

    dismiss.mockClear();
    await user.type(screen.getByLabelText('Why it matters'), ' again');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeOnTheScreen();
    expect(dismiss).toHaveBeenCalled();
    dismiss.mockRestore();
  });

  test('camera photo is imported, described, and the temp copy discarded', async () => {
    const { vault, external, discarded } = makeTestVault();
    await external.writeFile('/cache/ImagePicker/photo1.jpg', new Uint8Array(5000).fill(7));
    (ImagePicker.launchCameraAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/ImagePicker/photo1.jpg', fileName: 'photo1.jpg', mimeType: 'image/jpeg' }],
    });
    await renderApp(vault);
    await newCase('Mould');
    await user.press(screen.getByRole('button', { name: 'Take a photo' }));
    expect(await screen.findByText('Evidence #1')).toBeOnTheScreen();
    expect(discarded).toEqual(['file:///cache/ImagePicker/photo1.jpg']);

    const title = screen.getByLabelText('Title');
    await user.clear(title);
    await user.type(title, 'Mould behind fridge');
    await user.type(screen.getByLabelText('What it shows'), 'Black mould on the wall behind the fridge.');
    await user.type(screen.getByLabelText('Why it matters'), 'Landlord was told in March.');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeOnTheScreen();
    // The signed record kept the capture-time text, so the app offers to sign again.
    expect(screen.getByText(/signed record has the earlier title/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Sign again with current text' }));
    expect(await screen.findByText(/Signed\. Timestamp it/)).toBeOnTheScreen();

    const [id] = await vault.fs.list(CASES_DIR);
    const m = await loadCase(vault.fs, `${CASES_DIR}/${id}`);
    expect(m.items[0]).toMatchObject({ title: 'Mould behind fridge', kind: 'photo' });
    expect(m.items[0]!.attestations).toHaveLength(2);
  });

  test('a photo shows on its item and in the timeline, decrypted in memory only', async () => {
    const { vault, disk, external } = makeTestVault();
    const photo = fromBase64(THERMOSTAT_JPEG_BASE64);
    await external.writeFile('/cache/ImagePicker/thermostat.jpg', photo);
    (ImagePicker.launchCameraAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/ImagePicker/thermostat.jpg', fileName: 'thermostat.jpg', mimeType: 'image/jpeg' }],
    });
    await renderApp(vault);
    await newCase('Heat');
    await user.press(screen.getByRole('button', { name: 'Take a photo' }));
    expect(await screen.findByLabelText(/Photo for evidence 1: Photo\. View full screen/)).toBeOnTheScreen();

    // The timeline uses the small preview embedded in the photo, not the whole photo.
    const [id] = await vault.fs.list(CASES_DIR);
    const root = `${CASES_DIR}/${id}`;
    const item = (await loadCase(vault.fs, root)).items[0]!;
    const preview = readExifThumbnail(photo)!;
    expect(await loadThumbnail(vault, root, item)).toBe(`data:image/jpeg;base64,${Buffer.from(preview).toString('base64')}`);
    expect(preview.length).toBeLessThan(photo.length / 4);

    // Neither the photo nor its preview is readable on "disk".
    const probe = Buffer.from(preview.subarray(200, 232)).toString('latin1');
    for (const [path, bytes] of disk.files) expect({ path, leaked: Buffer.from(bytes).toString('latin1').includes(probe) }).toEqual({ path, leaked: false });
  });

  test('export checks the RTB rules, then shares a zip without the access code', async () => {
    const { vault } = makeTestVault();
    await renderApp(vault);
    await newCase('Repairs');
    await addNote('Repair request', 'Asked for the sink to be fixed.', 'Shows the request date');
    await goBack();
    await user.press(await screen.findByRole('button', { name: 'Check and export evidence package' }));

    // Not stamped yet: a warning, not an error, so a normal export is offered.
    expect(await screen.findByText(/has not been timestamped yet/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Export package' }));
    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalled());
    const [uri, opts] = (Sharing.shareAsync as jest.Mock).mock.calls.at(-1);
    expect(opts).toMatchObject({ mimeType: 'application/zip' });
    expect(uri).toMatch(/^memory:\/\/\/RTB-Evidence-910001234-\d{4}-\d{2}-\d{2}\.zip$/);

    const files = await listFilesRecursive(vault.exports, '/');
    expect(files).toEqual([expect.stringMatching(/\.zip$/)]); // the unzipped copy is removed
    const zip = Buffer.from(await vault.exports.readFile(files[0]!.replace(/^/, '/'))).toString('latin1');
    expect(zip).toContain('00-Digital-Evidence-Details-Summary.pdf');
    expect(zip).toContain('01-Repair-request-');
    expect(zip).not.toContain('SECRET-77');
  });

  test('backup asks for matching passphrases', async () => {
    const { vault } = makeTestVault();
    await renderApp(vault);
    await newCase('Backup test');
    await user.press(screen.getByRole('button', { name: 'Back up this case' }));
    await user.type(screen.getByLabelText('Backup passphrase'), 'one passphrase');
    await user.type(screen.getByLabelText('Repeat passphrase'), 'other passphrase');
    await user.press(screen.getByRole('button', { name: 'Create backup and share' }));
    expect(await screen.findByText('The passphrases do not match.')).toBeOnTheScreen();
  });

  test('backup creates a shareable zip with a matching passphrase', async () => {
    const { vault } = makeTestVault();
    await renderApp(vault);
    await newCase('Backup ok');
    await addNote('Lease scan note', 'Kept a copy of the lease.', 'Shows the tenancy terms');
    await goBack();
    await user.press(screen.getByRole('button', { name: 'Back up this case' }));
    await user.type(screen.getByLabelText('Backup passphrase'), 'correct horse');
    await user.type(screen.getByLabelText('Repeat passphrase'), 'correct horse');
    await user.press(screen.getByRole('button', { name: 'Create backup and share' }));
    expect(await screen.findByText(/Backup ready/)).toBeOnTheScreen();
    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalled());
    const [uri, opts] = (Sharing.shareAsync as jest.Mock).mock.calls.at(-1);
    expect(opts).toMatchObject({ mimeType: 'application/zip' });
    expect(uri).toMatch(/^memory:\/\/\/rt-buddy-backup-\d{4}-\d{2}-\d{2}\.zip$/);
    const files = await listFilesRecursive(vault.exports, '/');
    expect(files.some((f) => f.endsWith('.zip'))).toBe(true);
  });

  test('gallery import brings photos into the case and discards temp copies', async () => {
    const { vault, external, discarded } = makeTestVault();
    await external.writeFile('/cache/ImagePicker/gallery1.jpg', new Uint8Array(4000).fill(9));
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/ImagePicker/gallery1.jpg', fileName: 'gallery1.jpg', mimeType: 'image/jpeg' }],
    });
    await renderApp(vault);
    await newCase('Gallery import');
    await user.press(screen.getByRole('button', { name: 'Import from gallery' }));
    expect(await screen.findByText(/Added 1 item/)).toBeOnTheScreen();
    expect(discarded).toEqual(['file:///cache/ImagePicker/gallery1.jpg']);
    const [id] = await vault.fs.list(CASES_DIR);
    const m = await loadCase(vault.fs, `${CASES_DIR}/${id}`);
    expect(m.items).toHaveLength(1);
    expect(m.items[0]).toMatchObject({ kind: 'photo', original: expect.objectContaining({ originalName: 'gallery1.jpg' }) });
  });

  test('document import brings a PDF into the case', async () => {
    const { vault, external, discarded } = makeTestVault();
    await external.writeFile('/cache/DocumentPicker/lease.pdf', new Uint8Array(2500).fill(11));
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/DocumentPicker/lease.pdf', name: 'lease.pdf', mimeType: 'application/pdf' }],
    });
    await renderApp(vault);
    await newCase('Document import');
    await user.press(screen.getByRole('button', { name: 'Import a file' }));
    expect(await screen.findByText(/Added 1 file/)).toBeOnTheScreen();
    expect(discarded).toEqual(['file:///cache/DocumentPicker/lease.pdf']);
    const [id] = await vault.fs.list(CASES_DIR);
    const m = await loadCase(vault.fs, `${CASES_DIR}/${id}`);
    expect(m.items[0]).toMatchObject({ kind: 'document', original: expect.objectContaining({ originalName: 'lease.pdf' }) });
  });

  test('every button on the main screens has an accessible name', async () => {
    const { vault } = makeTestVault();
    await renderApp(vault);
    await screen.findByText(/No cases yet/);
    for (const b of screen.getAllByRole('button')) expect(b.props.accessibilityLabel ?? within(b).queryByText(/./)).toBeTruthy();
    await newCase('A11y');
    for (const b of screen.getAllByRole('button')) expect(b.props.accessibilityLabel ?? within(b).queryByText(/./)).toBeTruthy();
  });
});
