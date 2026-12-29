import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { useWayBack } from './use-way-back';

function List() {
  const { opened, listRef, open, back } = useWayBack<string>();
  return (
    <>
      <div ref={listRef} data-testid="list" hidden={opened !== undefined}>
        <button
          type="button"
          onClick={(event) => {
            open('a', event.currentTarget);
          }}
        >
          Entry
        </button>
      </div>
      {opened !== undefined && (
        <button type="button" onClick={back}>
          Back
        </button>
      )}
    </>
  );
}

describe('useWayBack', () => {
  it('STW-130 brings the list back at its place, with the focus on the entry', async () => {
    render(<List />);
    const list = screen.getByTestId('list');
    list.scrollTop = 120;
    await userEvent.click(screen.getByRole('button', { name: 'Entry' }));
    // A browser forgets where a hidden region was scrolled to.
    list.scrollTop = 0;
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(list.scrollTop).toBe(120);
    expect(screen.getByRole('button', { name: 'Entry' })).toHaveFocus();
  });
});
