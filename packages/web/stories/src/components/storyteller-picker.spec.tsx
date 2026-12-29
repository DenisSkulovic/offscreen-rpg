import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CatalogueProfiles } from '@offscreen/story-play/schemas';
import { http } from 'msw';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  catalogue,
  id,
  OWNER_TAG,
  profile,
  refusal,
} from '../../test/fixtures/api';
import { closed, renderScoped, write } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { profilesOptions } from '../queries';
import type { Drafts, StorytellerChoice } from '../storyteller-choice';
import { StorytellerPicker } from './storyteller-picker';

type OnChange = (choice: StorytellerChoice) => void;

/** The form's part: it holds the choice. */
function Holder({ onChange }: { onChange: OnChange }) {
  const [held, setHeld] = useState<{
    chosen?: StorytellerChoice;
    drafts: Drafts;
  }>({ drafts: {} });
  return (
    <StorytellerPicker
      ownerTag={OWNER_TAG}
      problem={null}
      value={held.chosen}
      drafts={held.drafts}
      onChange={(patch) => {
        if ('chosen' in patch) {
          onChange(patch.chosen);
        }
        setHeld((before) => ({ ...before, ...patch }));
      }}
    />
  );
}

type Shown = Awaited<ReturnType<typeof open>>['dialog'];

/** Opens the dialog over the profiles already read, or while they are read for the first time. */
async function open(read: CatalogueProfiles | null = catalogue()) {
  const onChange = vi.fn();
  const { queryKey } = profilesOptions(OWNER_TAG);
  const user = userEvent.setup();
  const { client } = renderScoped(
    <Holder onChange={onChange} />,
    undefined,
    (cache) => {
      if (read) {
        cache.setQueryData(queryKey, read);
      }
    },
  );
  const reopen = async () => {
    await user.click(
      screen.getByRole('button', { name: 'Choose a storyteller' }),
    );
    return within(await screen.findByRole('dialog', { name: 'Storytellers' }));
  };
  const dialog = await reopen();
  /** A later read of the catalogue. */
  const relist = (profiles: CatalogueProfiles) => {
    act(() => {
      client.setQueryData(queryKey, profiles);
    });
  };
  return { user, dialog, reopen, relist, onChange };
}

type User = ReturnType<typeof userEvent.setup>;

const NOT_USED = /change to the storyteller prompt is not used yet.*Select/;

/** What the form says of a kept change. */
const notice = () => screen.getByRole('status');

/** The page behind the open window. */
const beside = () => {
  const overlay = document.querySelector('[data-slot="dialog-overlay"]');
  if (!overlay) {
    throw new Error('no window is open');
  }
  return overlay;
};

const box = (dialog: Shown) =>
  dialog.getByRole('textbox', { name: 'Storyteller prompt' });
const select = (dialog: Shown) =>
  dialog.getByRole('button', { name: 'Select' });
const view = (
  user: ReturnType<typeof userEvent.setup>,
  dialog: Shown,
  name: string,
) => user.click(dialog.getByRole('button', { name }));

/** The catalogue without Novelist. */
const withoutNovelist = () => ({
  ...catalogue(),
  items: [profile(2, 'Observer')],
});

describe('StorytellerPicker', () => {
  it('STW-43 names the default, views it first, and Select chooses another', async () => {
    const { user, dialog, reopen } = await open();
    expect(dialog.getByText('How Observer writes')).toBeVisible();
    expect(screen.getByText('Storyteller: Observer (default)')).toBeVisible();
    await view(user, dialog, 'Novelist');
    expect(dialog.getByText('How Novelist writes')).toBeVisible();
    await user.click(select(dialog));
    await closed();
    expect(screen.getByText('Storyteller: Novelist')).toBeVisible();
    const again = await reopen();
    expect(again.getByText('How Novelist writes')).toBeVisible();
    expect(select(again)).toBeDisabled();
  });

  it('STW-45 viewing another Storyteller and closing chooses nothing', async () => {
    const { user, dialog, onChange } = await open();
    await view(user, dialog, 'Novelist');
    await user.keyboard('{Escape}');
    await closed();
    expect(screen.getByText('Storyteller: Observer (default)')).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('STW-43 with no default it says one must be chosen', async () => {
    const { dialog } = await open(catalogue(null));
    expect(dialog.getByText('How Novelist writes')).toBeVisible();
    expect(
      screen.getByText(/default storyteller is unavailable; choose one/),
    ).toBeInTheDocument();
  });

  it('STW-60 STW-30 says in the dialog that storytellers are loading, and lists none', async () => {
    server.use(
      http.get(
        '*/api/storyteller/profiles',
        () => new Promise<never>(() => undefined),
      ),
    );
    const { dialog } = await open(null);
    expect(dialog.getByRole('status')).toHaveTextContent(
      'Loading the storytellers',
    );
    expect(
      screen.getByText('Storyteller: the default storyteller'),
    ).toBeInTheDocument();
  });

  it('STW-62 keeps a chosen profile, with its revision, that a later read no longer lists', async () => {
    const { user, dialog, relist, onChange } = await open();
    await view(user, dialog, 'Novelist');
    await user.click(select(dialog));
    await closed();
    relist(withoutNovelist());
    expect(screen.getByText('Storyteller: Novelist')).toBeVisible();
    expect(onChange).toHaveBeenCalledWith({
      profile: profile(1, 'Novelist'),
      prompt: 'Novelist instructions',
    });
  });

  it('STW-29 STW-43 STW-46 a storyteller is chosen and edited by keyboard alone', async () => {
    const { user, dialog, onChange } = await open();
    const tabTo = async (target: HTMLElement) => {
      for (let step = 0; step < 8 && !target.matches(':focus'); step += 1) {
        await user.tab();
      }
      expect(target).toHaveFocus();
    };
    await tabTo(dialog.getByRole('button', { name: 'Novelist' }));
    await user.keyboard('{Enter}');
    await tabTo(box(dialog));
    await user.keyboard('{Control>}{End}{/Control}!');
    await tabTo(select(dialog));
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith({
      profile: profile(1, 'Novelist'),
      prompt: 'Novelist instructions!',
    });
  });

  it('STW-46 STW-53 states the size against the bound, refuses a blank text and restores the own one', async () => {
    const { user, dialog } = await open();
    const field = box(dialog);
    expect(field).toHaveAttribute('dir', 'auto');
    expect(field).toHaveAccessibleDescription(/^21 \/ 8192$/);
    expect(
      dialog.queryByRole('button', { name: /restore/i }),
    ).not.toBeInTheDocument();
    await user.clear(field);
    expect(select(dialog)).toBeDisabled();
    expect(field).toHaveAccessibleDescription(/blank/);
    expect(field).toHaveAttribute('aria-invalid', 'true');
    await user.click(dialog.getByRole('button', { name: /restore/i }));
    expect(field).toHaveValue('Observer instructions');
    expect(select(dialog)).toBeEnabled();
  });

  it('STW-46 refuses a text beyond the bound, counted in bytes', async () => {
    const { user, dialog } = await open();
    const field = box(dialog);
    await user.clear(field);
    await write(user, field, '\u20ac'.repeat(2731));
    expect(select(dialog)).toBeDisabled();
    expect(field).toHaveAccessibleDescription(/8193 \/ 8192 .*too long/);
    expect(dialog.getByRole('alert')).toHaveTextContent(/too long/);
  });

  it.each([
    ['Escape', (user: User) => user.keyboard('{Escape}')],
    ['a click beside the window', (user: User) => user.click(beside())],
    [
      'the Close control',
      (user: User) => user.click(screen.getByRole('button', { name: 'Close' })),
    ],
  ])(
    'STW-65 STW-45 keeps each storyteller’s edit after %s, and chooses nothing',
    async (_, close) => {
      const { user, dialog, reopen, onChange } = await open();
      await write(user, box(dialog), ' one');
      await view(user, dialog, 'Novelist');
      await write(user, box(dialog), ' two');
      await close(user);
      await closed();
      expect(screen.getByText('Storyteller: Observer (default)')).toBeVisible();
      expect(onChange).not.toHaveBeenCalled();
      const again = await reopen();
      expect(box(again)).toHaveValue('Observer instructions one');
      await view(user, again, 'Novelist');
      expect(box(again)).toHaveValue('Novelist instructions two');
    },
  );

  it('STW-65 keeps the edit of one storyteller when another is chosen', async () => {
    const { user, dialog, reopen } = await open();
    await write(user, box(dialog), ' one');
    await user.click(select(dialog));
    await closed();
    const again = await reopen();
    await view(user, again, 'Novelist');
    await user.click(select(again));
    await closed();
    const last = await reopen();
    await view(user, last, 'Observer');
    expect(box(last)).toHaveValue('Observer instructions one');
  });

  it('STW-65 shows the own text again after a chosen edit was restored and the window closed', async () => {
    const { user, dialog, reopen } = await open();
    await write(user, box(dialog), ' one');
    await user.click(select(dialog));
    await closed();
    const again = await reopen();
    await user.click(again.getByRole('button', { name: /restore/i }));
    await user.keyboard('{Escape}');
    await closed();
    expect(box(await reopen())).toHaveValue('Observer instructions');
  });

  it('STW-65 STW-47 a text restored to the own one is no edit and follows a later read', async () => {
    const { user, dialog, reopen, relist } = await open();
    await write(user, box(dialog), ' one');
    await user.click(dialog.getByRole('button', { name: /restore/i }));
    await user.keyboard('{Escape}');
    await closed();
    relist({
      ...catalogue(),
      items: [{ ...profile(2, 'Observer'), instructions: 'Newer' }],
    });
    expect(box(await reopen())).toHaveValue('Newer');
  });

  it('STW-95 says that an edit closed without Select is not used yet, until Select takes it', async () => {
    const { user, dialog, reopen } = await open();
    await write(user, box(dialog), ' one');
    await user.keyboard('{Escape}');
    await closed();
    expect(notice()).toHaveTextContent(NOT_USED);
    await user.click(select(await reopen()));
    await closed();
    expect(notice()).toHaveTextContent(/^$/);
  });

  it.each([
    [
      'another edit',
      (user: User, shown: Shown) => write(user, box(shown), ' two'),
    ],
    [
      'Restore original',
      (user: User, shown: Shown) =>
        user.click(shown.getByRole('button', { name: /restore/i })),
    ],
  ])(
    'STW-95 says so after %s over a chosen edit, closed without Select',
    async (_, change) => {
      const { user, dialog, reopen } = await open();
      await write(user, box(dialog), ' one');
      await user.click(select(dialog));
      await closed();
      expect(notice()).toHaveTextContent(/^$/);
      await change(user, await reopen());
      await user.keyboard('{Escape}');
      await closed();
      expect(notice()).toHaveTextContent(NOT_USED);
    },
  );

  it('STW-95 says nothing for an edit of a storyteller that will not write', async () => {
    const { user, dialog } = await open();
    await view(user, dialog, 'Novelist');
    await write(user, box(dialog), ' two');
    await user.keyboard('{Escape}');
    await closed();
    expect(notice()).toHaveTextContent(/^$/);
  });

  it('STW-65 an edit not taken keeps its storyteller listed after a later read drops it', async () => {
    const { user, dialog, reopen, relist } = await open();
    await view(user, dialog, 'Novelist');
    await write(user, box(dialog), ' two');
    await user.keyboard('{Escape}');
    await closed();
    relist(withoutNovelist());
    const again = await reopen();
    await view(user, again, 'Novelist');
    expect(box(again)).toHaveValue('Novelist instructions two');
  });

  it('STW-59 says when Select would replace an edited text with another storyteller’s', async () => {
    const { user, dialog, reopen } = await open();
    await write(user, box(dialog), ' one');
    await user.click(select(dialog));
    await closed();
    const again = await reopen();
    expect(again.queryByText(/replaces/)).not.toBeInTheDocument();
    await view(user, again, 'Novelist');
    expect(select(again)).toHaveAccessibleDescription(
      /replaces your edited prompt for Observer/,
    );
  });

  it('STW-65 an edited choice that leaves the list stays listed and viewed', async () => {
    const { user, dialog, reopen, relist } = await open();
    await view(user, dialog, 'Novelist');
    await write(user, box(dialog), ' two');
    await user.click(select(dialog));
    await closed();
    relist(withoutNovelist());
    const again = await reopen();
    expect(again.getByRole('button', { name: 'Novelist' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(box(again)).toHaveValue('Novelist instructions two');
    expect(select(again)).toBeDisabled();
  });

  it('STW-65 an edited storyteller dropped by a later read while its dialog is open stays viewed, and Select takes it', async () => {
    const { user, dialog, relist } = await open();
    await view(user, dialog, 'Novelist');
    await write(user, box(dialog), ' two');
    relist(withoutNovelist());
    expect(box(dialog)).toHaveValue('Novelist instructions two');
    await user.click(select(dialog));
    await closed();
    expect(
      screen.getByText('Storyteller: Novelist, prompt edited'),
    ).toBeVisible();
  });

  it('STW-62 STW-47 an edited text stays with the revision that filled it when the list moves on', async () => {
    const { user, dialog, reopen, relist, onChange } = await open();
    await write(user, box(dialog), ' one');
    await user.click(select(dialog));
    await closed();
    expect(onChange).toHaveBeenCalledWith({
      profile: profile(2, 'Observer'),
      prompt: 'Observer instructions one',
    });
    const newer = {
      ...profile(2, 'Observer'),
      headRevisionId: id(60),
      headRevision: 2,
      instructions: 'Newer instructions',
    };
    relist({ ...catalogue(), items: [newer] });
    const again = await reopen();
    expect(box(again)).toHaveValue('Observer instructions one');
    expect(select(again)).toBeDisabled();
    await write(user, box(again), '!');
    expect(select(again)).toBeEnabled();
  });

  it('STW-60 when none can be read the dialog promises nothing about beginning without one', async () => {
    server.use(
      http.get('*/api/storyteller/profiles', () => refusal(404, 'not_found')),
    );
    const { dialog } = await open(null);
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      /^The storytellers could not be loaded\.Try again$/,
    );
  });
});
