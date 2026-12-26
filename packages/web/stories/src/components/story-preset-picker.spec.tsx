import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CatalogueTemplates } from '@offscreen/story-play/schemas';
import { describe, expect, it, vi } from 'vitest';
import { OWNER_TAG, template, templates } from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { presetsOptions } from '../queries';
import { StoryPresetPicker } from './story-preset-picker';

async function open(
  premise = '',
  presets: CatalogueTemplates = { items: templates() },
) {
  const onChange = vi.fn();
  renderScoped(
    <StoryPresetPicker
      ownerTag={OWNER_TAG}
      premise={premise}
      onChange={onChange}
    />,
    undefined,
    (cache) => {
      cache.setQueryData(presetsOptions(OWNER_TAG).queryKey, presets);
    },
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Pick a story preset' }),
  );
  return onChange;
}
const view = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }));
const select = () => screen.getByRole('button', { name: 'Select' });

describe('StoryPresetPicker', () => {
  it('STW-42 STW-53 views the first preset with its summary and text, in their own direction', async () => {
    await open();
    expect(screen.getByRole('dialog', { name: 'Story presets' })).toBeVisible();
    expect(screen.getByText('About Fish')).toHaveAttribute('dir', 'auto');
    expect(screen.getByText('The fish strike.')).toHaveAttribute('dir', 'auto');
  });

  it('STW-58 Select fills with the viewed preset', async () => {
    const onChange = await open();
    await view('Lighthouse');
    expect(screen.queryByText('The fish strike.')).not.toBeInTheDocument();
    await userEvent.click(select());
    expect(onChange.mock.calls).toEqual([[{ premise: 'A keeper waits.' }]]);
  });

  it('STW-42 STW-58 views the preset whose text the field holds, and disables Select for it and for one without text', async () => {
    await open('A keeper waits.');
    expect(screen.getByText('A keeper waits.')).toBeVisible();
    expect(select()).toBeDisabled();
    expect(screen.queryByText(/replaces/)).not.toBeInTheDocument();
    await view('Empty');
    expect(select()).toBeDisabled();
  });

  it('STW-59 says when Select would replace own words, as its description', async () => {
    await open('My own');
    expect(select()).toHaveAccessibleDescription(
      /replaces what you have written/,
    );
    await view('Empty');
    expect(screen.queryByText(/replaces/)).not.toBeInTheDocument();
  });

  it('STW-58 a preset whose text the field already holds is disabled, whichever preset filled it', async () => {
    const items = [
      template('a', 'One', 'Same.'),
      template('b', 'Two', 'Same.'),
    ];
    await open('Same.', { items });
    await view('Two');
    expect(select()).toBeDisabled();
  });

  it('STW-60 says that there are no presets', async () => {
    await open('', { items: [] });
    expect(screen.getByText('There are no story presets yet.')).toBeVisible();
  });
});
