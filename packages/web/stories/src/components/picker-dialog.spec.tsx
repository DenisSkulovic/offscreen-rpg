import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { closed } from '../../test/fixtures/render';
import { PickerDialog, type PickerItem } from './picker-dialog';

const item = (id: string): PickerItem => ({
  id,
  name: `Item ${id}`,
  detail: <p>{`About ${id}`}</p>,
  selectable: true,
});

async function open(initialId: string | undefined) {
  const onSelect = vi.fn();
  const user = userEvent.setup();
  render(
    <PickerDialog
      trigger="Pick"
      title="Things"
      items={[item('a'), item('b'), item('c')]}
      initialId={initialId}
      unavailable="None."
      failed={false}
      onSelect={onSelect}
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Pick' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Things' }));
  return { user, onSelect, dialog };
}

describe('PickerDialog', () => {
  it('STW-42 STW-43 views the initial item, and Select takes the one viewed from the keyboard', async () => {
    const { user, onSelect, dialog } = await open('b');
    expect(dialog.getByRole('region', { name: 'Item b' })).toHaveTextContent(
      'About b',
    );
    dialog.getByRole('button', { name: 'Item c' }).focus();
    await user.keyboard('{Enter}');
    expect(dialog.getByRole('button', { name: 'Item c' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    dialog.getByRole('button', { name: 'Select' }).focus();
    await user.keyboard('{Enter}');
    await closed();
    expect(onSelect.mock.calls).toEqual([['c']]);
  });

  it('STW-45 views the first without a match, forgets what was viewed, and Escape selects nothing', async () => {
    const { user, onSelect, dialog } = await open('gone');
    expect(dialog.getByRole('region', { name: 'Item a' })).toBeVisible();
    await user.click(dialog.getByRole('button', { name: 'Item b' }));
    await user.keyboard('{Escape}');
    await closed();
    await user.click(screen.getByRole('button', { name: 'Pick' }));
    expect(await screen.findByRole('region', { name: 'Item a' })).toBeVisible();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
