import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Starters } from '@offscreen/story-play/schemas';
import { describe, expect, it, vi } from 'vitest';
import {
  catalogue,
  OWNER_TAG,
  starter,
  starters,
} from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { profilesOptions } from '../queries';
import { startersOptions } from '../starter-queries';
import { StarterPicker } from './starter-picker';

const draft = (premise: string) => ({
  premise,
  chosen: undefined,
  drafts: {},
  starter: undefined,
});

async function open(premise = '', listed: Starters = { items: starters() }) {
  const onChange = vi.fn();
  renderScoped(
    <StarterPicker
      ownerTag={OWNER_TAG}
      draft={draft(premise)}
      onChange={onChange}
    />,
    undefined,
    (cache) => {
      cache.setQueryData(startersOptions(OWNER_TAG).queryKey, listed);
      cache.setQueryData(profilesOptions(OWNER_TAG).queryKey, catalogue());
    },
  );
  await userEvent.click(screen.getByRole('button', { name: 'Pick a starter' }));
  return onChange;
}
const view = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }));
const select = () => screen.getByRole('button', { name: 'Select' });

describe('StarterPicker', () => {
  it('STW-42 STW-53 views the first starter with its summary and text, in their own direction', async () => {
    await open();
    expect(screen.getByRole('dialog', { name: 'Starters' })).toBeVisible();
    expect(screen.getByText('About Fish')).toHaveAttribute('dir', 'auto');
    expect(screen.getByText('The fish strike.')).toHaveAttribute('dir', 'auto');
  });

  it('STW-42 Select fills with the viewed starter', async () => {
    const onChange = await open();
    await view('Lighthouse');
    expect(screen.queryByText('The fish strike.')).not.toBeInTheDocument();
    await userEvent.click(select());
    expect(onChange.mock.calls).toEqual([
      [{ premise: 'A keeper waits.', starter: undefined }],
    ]);
  });

  it('STW-42 views the starter whose text the field holds, and disables Select for it', async () => {
    await open('A keeper waits.');
    expect(screen.getByText('A keeper waits.')).toBeVisible();
    expect(select()).toBeDisabled();
    expect(screen.queryByText(/replaces/)).not.toBeInTheDocument();
  });

  it('STW-59 says when Select would replace own words, as its description', async () => {
    await open('My own');
    expect(select()).toHaveAccessibleDescription(
      /replaces what you have written/,
    );
    await view('Lighthouse');
    expect(select()).toBeEnabled();
  });

  it('STW-42 a starter whose text the field already holds is disabled, whichever starter filled it', async () => {
    const items = [starter('a', 'One', 'Same.'), starter('b', 'Two', 'Same.')];
    await open('Same.', { items });
    await view('Two');
    expect(select()).toBeDisabled();
  });

  it('STW-60 says that there are no starters', async () => {
    await open('', { items: [] });
    expect(screen.getByText('There are no starters yet.')).toBeVisible();
  });
});

describe('what a starter brings beside its prompt', () => {
  /** The Storytellers that can be chosen; `retired` is not among them. */
  const profilesSeen = catalogue();

  const show = async (brings: { storyteller?: string; hasSetup?: boolean }) => {
    const listed = starter('h', 'Harbour', 'A port.', brings);
    renderScoped(
      <StarterPicker
        ownerTag={OWNER_TAG}
        draft={draft('')}
        onChange={vi.fn()}
      />,
      undefined,
      (cache) => {
        cache.setQueryData(startersOptions(OWNER_TAG).queryKey, {
          items: [listed],
        });
        cache.setQueryData(profilesOptions(OWNER_TAG).queryKey, profilesSeen);
      },
    );
    await userEvent.click(screen.getByRole('button', { name: /^Pick a / }));
  };

  it('STW-153 the button and the window say starter', async () => {
    await show({});
    expect(
      screen.getByRole('dialog', { name: 'Starters' }),
    ).toBeInTheDocument();
  });

  it('STW-148 says that a starter has a prepared setup', async () => {
    await show({ hasSetup: true });
    expect(screen.getAllByText(/prepared setup/i)).not.toHaveLength(0);
  });

  it('STW-150 a starter whose Storyteller cannot be chosen says so and cannot be selected', async () => {
    await show({ storyteller: 'retired' });
    expect(select()).toBeDisabled();
    expect(screen.getAllByText(/Storyteller/)).not.toHaveLength(0);
  });
});
