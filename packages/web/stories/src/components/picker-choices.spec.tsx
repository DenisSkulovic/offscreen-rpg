import { Dialog } from '@offscreen/design-system';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { catalogueRead } from '../../test/fixtures/api';
import { PickerChoices, type PickerItem } from './picker-choices';
import { PickerWindow } from './picker-window';

const item = (id: string): PickerItem => ({
  id,
  name: `Item ${id}`,
  detail: <p>{`About ${id}`}</p>,
  selectable: true,
});

/** Select closes the window around it, so it stands in one. */
async function open(patch: Partial<ComponentProps<typeof PickerChoices>> = {}) {
  const onSelect = vi.fn();
  render(
    <PickerWindow trigger="Pick" title="Things">
      <PickerChoices
        label="Things"
        read={catalogueRead({})}
        wording={{
          loading: 'Loading the things',
          failed: 'The things could not be loaded.',
          stale: 'The things could not be refreshed.',
          empty: 'There are no things.',
        }}
        items={[item('a'), item('b'), item('c')]}
        initialId={undefined}
        onSelect={onSelect}
        {...patch}
      />
    </PickerWindow>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Pick' }));
  return onSelect;
}
const button = (name: string) => screen.getByRole('button', { name });

describe('PickerChoices', () => {
  it('STW-42 STW-43 views the initial item, and Select takes the one viewed, from the keyboard', async () => {
    const onSelect = await open({ initialId: 'b' });
    expect(screen.getByRole('region', { name: 'Item b' })).toHaveTextContent(
      'About b',
    );
    button('Item c').focus();
    await userEvent.keyboard('{Enter}');
    expect(button('Item c')).toHaveAttribute('aria-pressed', 'true');
    button('Select').focus();
    await userEvent.keyboard('{Enter}');
    expect(onSelect.mock.calls).toEqual([['c']]);
  });

  it('STW-42 views the first without a match, and viewing selects nothing', async () => {
    const onSelect = await open({ initialId: 'gone' });
    expect(screen.getByRole('region', { name: 'Item a' })).toBeVisible();
    await userEvent.click(button('Item b'));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('STW-59 a note describes Select, which is off for an item that cannot be selected', async () => {
    await open({
      items: [{ ...item('a'), note: 'It replaces yours.', selectable: false }],
    });
    expect(button('Select')).toHaveAccessibleDescription('It replaces yours.');
    expect(button('Select')).toBeDisabled();
  });

  it('STW-60 STW-30 says that it is loading', async () => {
    await open({ items: [], read: catalogueRead(undefined) });
    expect(screen.getByRole('status')).toHaveTextContent('Loading the things');
    expect(
      screen.queryByRole('button', { name: 'Select' }),
    ).not.toBeInTheDocument();
  });

  it('STW-60 says that there is nothing to list', async () => {
    await open({ items: [], read: catalogueRead({}) });
    expect(screen.getByText('There are no things.')).toBeVisible();
  });

  it('STW-60 STW-30 alerts when it cannot be read, and reads again on request', async () => {
    const read = catalogueRead(undefined, true);
    await open({ items: [], read });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The things could not be loaded.',
    );
    await userEvent.click(button('Try again'));
    expect(read.refetch).toHaveBeenCalledTimes(1);
  });

  it('STW-60 keeps what was read when a refresh fails, with a notice', async () => {
    await open({ read: catalogueRead({}, true) });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The things could not be refreshed.',
    );
    expect(button('Select')).toBeEnabled();
  });

  it('STW-60 STW-30 keeps "Try again" and its focus beside the items while they are read again', () => {
    const choices = (failed: boolean) => (
      <PickerChoices
        label="Things"
        read={{
          ...catalogueRead(undefined, failed),
          isFetching: !failed,
        }}
        wording={{
          loading: 'Loading the things',
          failed: 'The things could not be loaded.',
          stale: 'The things could not be refreshed.',
          empty: 'There are no things.',
        }}
        items={[item('a')]}
        initialId={undefined}
        onSelect={vi.fn()}
      />
    );
    // Outside a window there is nothing for Select to close, and it is not pressed.
    const { rerender } = render(<Dialog open>{choices(true)}</Dialog>);
    const again = button('Try again');
    again.focus();
    rerender(<Dialog open>{choices(false)}</Dialog>);
    expect(again).toHaveFocus();
    expect(again).toHaveAttribute('aria-disabled', 'true');
  });
});
