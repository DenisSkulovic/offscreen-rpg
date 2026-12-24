import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { template, templates } from '../../test/fixtures/api';
import { closed } from '../../test/fixtures/render';
import { StoryPresetPicker } from './story-preset-picker';

type Props = ComponentProps<typeof StoryPresetPicker>;

async function open(patch: Partial<Props> = {}) {
  const onFill = vi.fn();
  const props: Props = {
    presets: templates(),
    failed: false,
    premise: '',
    onFill,
    ...patch,
  };
  const user = userEvent.setup();
  const view = render(<StoryPresetPicker {...props} />);
  await user.click(screen.getByRole('button', { name: 'Pick a story preset' }));
  const dialog = within(
    await screen.findByRole('dialog', { name: 'Story presets' }),
  );
  const show = (next: Partial<Props>) => {
    view.rerender(<StoryPresetPicker {...props} {...next} />);
  };
  return { user, onFill, dialog, show };
}

describe('StoryPresetPicker', () => {
  it('STW-42 views the first preset with its summary and text, and Select fills with the viewed one', async () => {
    const { user, dialog, onFill } = await open();
    expect(dialog.getByText('The fish strike.')).toBeVisible();
    expect(dialog.getByText('About Fish')).toBeVisible();
    await user.click(dialog.getByRole('button', { name: 'Lighthouse' }));
    expect(dialog.getByText('A keeper waits.')).toBeVisible();
    expect(dialog.queryByText('The fish strike.')).not.toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Select' }));
    await closed();
    expect(onFill.mock.calls).toEqual([['A keeper waits.']]);
  });

  it('STW-42 views the preset whose text the field holds, and disables Select for it and for one without text', async () => {
    const { user, dialog } = await open({ premise: 'A keeper waits.' });
    expect(dialog.getByText('A keeper waits.')).toBeVisible();
    expect(dialog.getByRole('button', { name: 'Select' })).toBeDisabled();
    expect(dialog.queryByText(/replaces/)).not.toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Empty' }));
    expect(dialog.getByRole('button', { name: 'Select' })).toBeDisabled();
  });

  it('STW-42 STW-45 says when Select would replace own words, as its description; Close fills nothing', async () => {
    const { user, dialog, onFill } = await open({ premise: 'My own' });
    expect(dialog.getByText(/replaces what you have written/)).toBeVisible();
    expect(
      dialog.getByRole('button', { name: 'Select' }),
    ).toHaveAccessibleDescription(/replaces what you have written/);
    await user.click(dialog.getByRole('button', { name: 'Empty' }));
    expect(dialog.queryByText(/replaces/)).not.toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Close' }));
    await closed();
    expect(onFill).not.toHaveBeenCalled();
  });

  it('STW-42 a preset whose text the field already holds is disabled, whichever preset filled it', async () => {
    const { user, dialog } = await open({
      presets: [template('a', 'One', 'Same.'), template('b', 'Two', 'Same.')],
      premise: 'Same.',
    });
    await user.click(dialog.getByRole('button', { name: 'Two' }));
    expect(dialog.getByRole('button', { name: 'Select' })).toBeDisabled();
  });

  it('STW-42 STW-30 says politely that presets are loading, that there are none, and alerts when unreadable', async () => {
    const { dialog, show } = await open({ presets: undefined });
    expect(dialog.getByRole('status')).toHaveTextContent('Loading');
    show({ presets: [] });
    expect(dialog.getByRole('status')).toHaveTextContent(/no story presets/);
    show({ presets: undefined, failed: true });
    expect(dialog.getByRole('alert')).toHaveTextContent(/could not be read/);
    expect(
      dialog.queryByRole('button', { name: 'Select' }),
    ).not.toBeInTheDocument();
  });
});
