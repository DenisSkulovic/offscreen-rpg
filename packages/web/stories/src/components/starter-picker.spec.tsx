import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ComponentProps } from 'react';
import type { Starters } from '@offscreen/story-play/schemas';
import { describe, expect, it, vi } from 'vitest';
import {
  catalogue,
  OWNER_TAG,
  refusal,
  starter,
  starters,
} from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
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

describe('StarterPicker over what the form already holds', () => {
  const observer = () => {
    const [, profile] = catalogue().items;
    if (!profile) {
      throw new Error('no second Storyteller');
    }
    return { ...profile, builtinKey: 'observer' };
  };
  const novelist = () => {
    const [profile] = catalogue().items;
    if (!profile) {
      throw new Error('no first Storyteller');
    }
    return { ...profile, builtinKey: 'novelist' };
  };

  const openHolding = async (
    held: Partial<ComponentProps<typeof StarterPicker>['draft']>,
    brings: { storyteller?: string } = {},
  ) => {
    const onChange = vi.fn<(patch: object) => void>();
    renderScoped(
      <StarterPicker
        ownerTag={OWNER_TAG}
        draft={{ ...draft('A port.'), ...held }}
        onChange={onChange}
      />,
      undefined,
      (cache) => {
        cache.setQueryData(startersOptions(OWNER_TAG).queryKey, {
          items: [starter('h', 'Harbour', 'A port.', brings)],
        });
        cache.setQueryData(profilesOptions(OWNER_TAG).queryKey, {
          ...catalogue(),
          items: [novelist(), observer()],
        });
      },
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Pick a starter' }),
    );
    return onChange;
  };

  it('STW-149 Select of a starter without a setup removes a held one', async () => {
    const onChange = await openHolding({
      starter: { key: 'other', title: 'Other' },
    });
    expect(select()).toBeEnabled();
    await userEvent.click(select());
    const patch = onChange.mock.calls[0]?.[0];
    expect(patch).toHaveProperty('starter', undefined);
  });

  it('STW-149 is enabled where only the Storyteller would differ', async () => {
    const profile = observer();
    await openHolding(
      { chosen: { profile, prompt: profile.instructions } },
      { storyteller: 'novelist' },
    );
    expect(select()).toBeEnabled();
  });

  it('STW-59 says that Select replaces an edited storyteller prompt', async () => {
    await openHolding(
      { chosen: { profile: observer(), prompt: 'Mine.' } },
      { storyteller: 'novelist' },
    );
    expect(select()).toHaveAccessibleDescription(
      'Select replaces your edited prompt for Observer.',
    );
  });

  it('STW-53 isolates the direction of the held title', async () => {
    await openHolding({ starter: { key: 'h', title: 'Held title' } });
    await userEvent.keyboard('{Escape}');
    expect(screen.getByText('Held title').tagName).toBe('BDI');
  });
});

describe('StarterPicker while the Storytellers cannot be read', () => {
  it('STW-60 STW-150 says that the Storyteller could not be checked, and reads again on request', async () => {
    let answers = false;
    server.use(
      http.get('*/api/storyteller/profiles', () =>
        answers
          ? HttpResponse.json({
              ...catalogue(),
              items: catalogue().items.map((profile) => ({
                ...profile,
                builtinKey: 'novelist',
              })),
            })
          : refusal(404, 'not_found'),
      ),
    );
    renderScoped(
      <StarterPicker
        ownerTag={OWNER_TAG}
        draft={draft('')}
        onChange={vi.fn()}
      />,
      undefined,
      (cache) => {
        cache.setQueryData(startersOptions(OWNER_TAG).queryKey, {
          items: [
            starter('h', 'Harbour', 'A port.', { storyteller: 'novelist' }),
          ],
        });
      },
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Pick a starter' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Its Storyteller could not be checked.',
    );
    expect(screen.queryByText(/cannot be chosen/)).not.toBeInTheDocument();
    expect(select()).toBeDisabled();
    answers = true;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(select()).toBeEnabled();
    });
  });
});
