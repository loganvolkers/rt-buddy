import type { Meta, StoryObj } from '@storybook/react-native-web-vite';
import type { InitialState } from '@react-navigation/native';
import { createCase } from '@rt-buddy/core';
import { AppRoot } from '../App';
import { expect, userEvent, within } from 'storybook/test';
import { createMemoryVault, seedEmptyCase, seedIssueCase, seedReadyCase, seedTimelineCase } from '../testing/memory-vault';
import type { Vault } from '../vault';

/**
 * Whole screens rendered by the real app over an in-memory vault, starting
 * at a given route. The same stories back the screenshot and a11y tests.
 */
type Args = { vault: Vault; initialState?: InitialState };

const meta: Meta<Args> = {
  title: 'Screens',
  render: (_args, { loaded }) => <AppRoot vault={loaded.vault as Vault} {...(loaded.initialState ? { initialState: loaded.initialState as InitialState } : {})} />,
};
export default meta;
type Story = StoryObj<Args>;

const stack = (...routes: { name: string; params?: object }[]): InitialState => ({ index: routes.length - 1, routes }) as InitialState;

export const EmptyCaseList: Story = { loaders: [async () => ({ vault: createMemoryVault().vault })] };

export const CaseList: Story = { loaders: [async () => ({ vault: (await seedTimelineCase()).vault })] };

export const NewCase: Story = {
  loaders: [async () => ({ vault: createMemoryVault().vault, initialState: stack({ name: 'Cases' }, { name: 'NewCase' }) })],
};

export const CaseTimeline: Story = {
  loaders: [
    async () => {
      const s = await seedTimelineCase();
      return { vault: s.vault, initialState: stack({ name: 'Cases' }, { name: 'Case', params: { id: s.caseId } }) };
    },
  ],
};

export const ItemPhoto: Story = {
  loaders: [
    async () => {
      const s = await seedTimelineCase();
      return { vault: s.vault, initialState: stack({ name: 'Cases' }, { name: 'Case', params: { id: s.caseId } }, { name: 'Item', params: { id: s.caseId, itemId: s.itemIds[1]! } }) };
    },
  ],
};

export const ItemAudioWithTimeCodes: Story = {
  loaders: [
    async () => {
      const s = await seedTimelineCase();
      return { vault: s.vault, initialState: stack({ name: 'Cases' }, { name: 'Case', params: { id: s.caseId } }, { name: 'Item', params: { id: s.caseId, itemId: s.itemIds[2]! } }) };
    },
  ],
};

export const ExportWithIssues: Story = {
  loaders: [
    async () => {
      const s = await seedTimelineCase();
      return { vault: s.vault, initialState: stack({ name: 'Cases' }, { name: 'Case', params: { id: s.caseId } }, { name: 'Export', params: { id: s.caseId } }) };
    },
  ],
};

export const Note: Story = {
  loaders: [
    async () => {
      const s = await seedTimelineCase();
      return { vault: s.vault, initialState: stack({ name: 'Cases' }, { name: 'Case', params: { id: s.caseId } }, { name: 'Note', params: { id: s.caseId } }) };
    },
  ],
};

export const RtbDetails: Story = {
  loaders: [
    async () => {
      const s = await seedTimelineCase();
      return { vault: s.vault, initialState: stack({ name: 'Cases' }, { name: 'Case', params: { id: s.caseId } }, { name: 'RtbDetails', params: { id: s.caseId } }) };
    },
  ],
};

export const Backup: Story = {
  loaders: [
    async () => {
      const s = await seedTimelineCase();
      return { vault: s.vault, initialState: stack({ name: 'Cases' }, { name: 'Case', params: { id: s.caseId } }, { name: 'Backup', params: { id: s.caseId } }) };
    },
  ],
};

export const Restore: Story = {
  loaders: [async () => ({ vault: createMemoryVault().vault, initialState: stack({ name: 'Cases' }, { name: 'Backup', params: {} }) })],
};

export const PrivacyAndHelp: Story = {
  loaders: [async () => ({ vault: createMemoryVault().vault, initialState: stack({ name: 'Cases' }, { name: 'About' }) })],
};

export const CaseJustStarted: Story = {
  loaders: [
    async () => {
      const s = await seedEmptyCase();
      return { vault: s.vault, initialState: stack({ name: 'Cases' }, { name: 'Case', params: { id: s.caseId } }) };
    },
  ],
};

export const CaseAllReady: Story = {
  loaders: [
    async () => {
      const s = await seedReadyCase();
      return { vault: s.vault, initialState: stack({ name: 'Cases' }, { name: 'Case', params: { id: s.caseId } }) };
    },
  ],
};

export const ExportReady: Story = {
  loaders: [
    async () => {
      const s = await seedReadyCase();
      return { vault: s.vault, initialState: stack({ name: 'Cases' }, { name: 'Case', params: { id: s.caseId } }, { name: 'Export', params: { id: s.caseId } }) };
    },
  ],
};

/** Play test: fill in the missing field and save; the confirmation shows next to the Save button. */
export const ItemSaved: Story = {
  ...ItemAudioWithTimeCodes,
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await userEvent.type(await screen.findByLabelText('Why it matters'), 'Shows the noise keeps me awake.');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await expect(await screen.findByText('Saved.')).toBeInTheDocument();
  },
};

/** Play test: tap the Who/What/When/Where prompts to build a note. */
export const NoteWithPrompts: Story = {
  ...Note,
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a Who line' }));
    await userEvent.type(screen.getByLabelText('Note'), 'my landlord');
    await userEvent.click(screen.getByRole('button', { name: 'Add a What line' }));
  },
};

/** Play test: tap the photo to see it full screen. */
export const ItemPhotoFullScreen: Story = {
  ...ItemPhoto,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: /View full screen/ }));
    // The viewer is a modal, rendered outside the story root.
    await expect(await within(canvasElement.ownerDocument.body).findByRole('button', { name: 'Close' })).toBeInTheDocument();
  },
};

// --- Starting from a problem, and the correspondence log ----------------------

const issueRoute = async (opts: Parameters<typeof seedIssueCase>[0], ...more: { name: string; params?: object }[]) => {
  const s = await seedIssueCase(opts);
  return { vault: s.vault, initialState: stack({ name: 'Cases' }, { name: 'Case', params: { id: s.caseId } }, ...more.map((r) => ({ ...r, params: { id: s.caseId, ...r.params } }))) };
};

export const SomethingsWrong: Story = {
  loaders: [async () => ({ vault: createMemoryVault().vault, initialState: stack({ name: 'Cases' }, { name: 'NewIssue' }) })],
};

export const CaseListWithProblem: Story = { loaders: [async () => ({ vault: (await seedIssueCase()).vault })] };

export const ProblemWaitingForLandlord: Story = { loaders: [async () => issueRoute({})] };

export const ProblemFinalNoticeGiven: Story = { loaders: [async () => issueRoute({ stage: 'final-notice' })] };

export const EmergencyJustStarted: Story = {
  loaders: [
    async () => {
      const { vault } = createMemoryVault();
      await createCase(vault.fs, '/cases/c-demo00000005', { title: 'Ceiling leaking', issueType: 'emergency' }, { key: vault.key });
      return { vault, initialState: stack({ name: 'Cases' }, { name: 'Case', params: { id: 'c-demo00000005' } }) };
    },
  ],
};

export const PickALetter: Story = { loaders: [async () => issueRoute({}, { name: 'Compose' })] };

export const TracRepairLetter: Story = { loaders: [async () => issueRoute({}, { name: 'Compose', params: { templateId: 'trac-repairs-and-maintenance' } })] };

export const FinalNoticeLetter: Story = { loaders: [async () => issueRoute({}, { name: 'Compose', params: { templateId: 'rtb-final-notice' } })] };

export const TenancyDetails: Story = { loaders: [async () => issueRoute({}, { name: 'Tenancy' })] };

export const LogAMessage: Story = { loaders: [async () => issueRoute({}, { name: 'LogMessage' })] };

export const LogAnEmergencyCall: Story = { loaders: [async () => issueRoute({ type: 'emergency' }, { name: 'LogCall', params: { emergency: true } })] };

export const ShareIntoNothingShared: Story = {
  loaders: [async () => ({ vault: createMemoryVault().vault, initialState: stack({ name: 'Cases' }, { name: 'ShareInto' }) })],
};

/** Play test: switch the repair letter to its short text-message version. */
export const TracRepairLetterAsText: Story = {
  ...TracRepairLetter,
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await userEvent.click(await screen.findByRole('radio', { name: 'Short text message' }));
    await expect(await screen.findByLabelText(/^Letter preview: Hi Pat Landlord/)).toBeInTheDocument();
  },
};
