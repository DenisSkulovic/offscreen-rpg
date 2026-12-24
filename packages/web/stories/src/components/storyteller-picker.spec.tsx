import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CatalogueProfiles } from '@offscreen/story-play/schemas';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { catalogue, profile } from '../../test/fixtures/api';
import { closed, write } from '../../test/fixtures/render';
import type { StorytellerChoice } from '../storyteller-choice';
import { StorytellerPicker } from './storyteller-picker';

type Props = Readonly<{
  profiles: CatalogueProfiles | undefined;
  failed?: boolean;
  onChange?: (choice: StorytellerChoice) => void;
}>;

/** The form's part: it holds the choice. */
function Holder({ profiles, failed = false, onChange }: Props) {
  const [value, setValue] = useState<StorytellerChoice>();
  return (
    <StorytellerPicker
      profiles={profiles}
      failed={failed}
      value={value}
      onChange={(choice) => {
        onChange?.(choice);
        setValue(choice);
      }}
    />
  );
}

type Shown = Awaited<ReturnType<typeof open>>['dialog'];

async function open(props: Partial<Props> = {}) {
  const onChange = vi.fn();
  const all = { profiles: catalogue(), onChange, ...props };
  const user = userEvent.setup();
  const view = render(<Holder {...all} />);
  const reopen = async () => {
    await user.click(
      screen.getByRole('button', { name: 'Choose a storyteller' }),
    );
    return within(await screen.findByRole('dialog', { name: 'Storytellers' }));
  };
  const dialog = await reopen();
  /** A later read of the catalogue. */
  const relist = (profiles: CatalogueProfiles) => {
    view.rerender(<Holder {...all} profiles={profiles} />);
  };
  return { user, dialog, reopen, relist, onChange };
}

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
    const { dialog } = await open({ profiles: catalogue(null) });
    expect(dialog.getByText('How Novelist writes')).toBeVisible();
    expect(
      screen.getByText(/default storyteller is unavailable; choose one/),
    ).toBeInTheDocument();
  });

  it('STW-43 STW-30 says politely that storytellers are loading', async () => {
    const { dialog } = await open({ profiles: undefined });
    expect(dialog.getByRole('status')).toHaveTextContent(
      'Loading storytellers',
    );
  });

  it('STW-43 STW-30 alerts when the storytellers cannot be read', async () => {
    const { dialog } = await open({ profiles: undefined, failed: true });
    expect(dialog.getByRole('alert')).toHaveTextContent(
      'The default storyteller will write your story.',
    );
  });

  it('STW-46 states the size against the bound, refuses a blank or too long text, and restores the own text', async () => {
    const { user, dialog } = await open();
    const field = box(dialog);
    expect(field).toHaveAccessibleDescription(/^21 \/ 8192$/);
    expect(
      dialog.queryByRole('button', { name: /restore/i }),
    ).not.toBeInTheDocument();
    await user.clear(field);
    expect(select(dialog)).toBeDisabled();
    expect(field).toHaveAccessibleDescription(/blank/);
    expect(field).toHaveAttribute('aria-invalid', 'true');
    await write(user, field, '\u20ac'.repeat(2731));
    expect(select(dialog)).toBeDisabled();
    expect(field).toHaveAccessibleDescription(/8193 \/ 8192 .*too long/);
    expect(dialog.getByRole('alert')).toHaveTextContent(/too long/);
    await user.click(dialog.getByRole('button', { name: /restore/i }));
    expect(field).toHaveValue('Observer instructions');
    expect(select(dialog)).toBeEnabled();
  });

  it('STW-46 STW-45 keeps each storyteller’s edits while the dialog is open, and drops them on closing', async () => {
    const { user, dialog, reopen } = await open();
    await write(user, box(dialog), ' one');
    await view(user, dialog, 'Novelist');
    await write(user, box(dialog), ' two');
    await view(user, dialog, 'Observer');
    expect(box(dialog)).toHaveValue('Observer instructions one');
    await user.keyboard('{Escape}');
    await closed();
    expect(screen.getByText('Storyteller: Observer (default)')).toBeVisible();
    const again = await reopen();
    expect(box(again)).toHaveValue('Observer instructions');
  });

  it('STW-46 says when Select would replace an edited text with another storyteller’s', async () => {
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

  it('STW-46 an edited choice that leaves the list stays listed and viewed', async () => {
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

  it('STW-46 an edited storyteller dropped by a later read while its dialog is open stays viewed, and Select takes it', async () => {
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
});
