import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { NextPage } from './next-page';

const page = (state: {
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  isFetchNextPageError?: boolean;
}) => ({
  hasNextPage: true,
  isFetchingNextPage: false,
  isFetchNextPageError: false,
  fetchNextPage: vi.fn(() => Promise.reject(new Error('lost'))),
  ...state,
});
const show = (read: ReturnType<typeof page>) =>
  render(
    <NextPage
      read={read}
      label="More"
      failure="More could not be loaded."
      listRef={{ current: null }}
    />,
  );

describe('next page', () => {
  it('LW-16 reads the next page only when asked, by keyboard too', async () => {
    const read = page({});
    show(read);
    expect(read.fetchNextPage).not.toHaveBeenCalled();
    screen.getByRole('button', { name: 'More' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(read.fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it('LW-16 offers nothing when there is no further page', () => {
    show(page({ hasNextPage: false }));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('LW-16 while a further page is read the button keeps focus, ignores presses and announces the wait', async () => {
    const read = page({});
    const more = (state: ReturnType<typeof page>) => (
      <NextPage
        read={state}
        label="More"
        failure="More could not be loaded."
        listRef={{ current: null }}
      />
    );
    const view = render(more(read));
    const status = screen.getByRole('status');
    expect(status).toBeEmptyDOMElement();
    const button = screen.getByRole('button', { name: 'More' });
    button.focus();
    view.rerender(more({ ...read, isFetchingNextPage: true }));
    expect(status).toHaveTextContent('Loading…');
    expect(button).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(button);
    expect(read.fetchNextPage).not.toHaveBeenCalled();
  });

  it('LW-12 LW-16 a further page that failed is an alert, and the same button tries again without losing focus', async () => {
    const read = page({});
    const more = (state: ReturnType<typeof page>) => (
      <NextPage
        read={state}
        label="More"
        failure="More could not be loaded."
        listRef={{ current: null }}
      />
    );
    const view = render(more(read));
    const button = screen.getByRole('button', { name: 'More' });
    button.focus();
    view.rerender(more({ ...read, isFetchNextPageError: true }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'More could not be loaded.',
    );
    expect(button).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(read.fetchNextPage).toHaveBeenCalledTimes(1);
    // The status of the read stays failed until its retry is answered.
    view.rerender(
      more({ ...read, isFetchNextPageError: true, isFetchingNextPage: true }),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });

  it('LW-16 a next page that fails leaves the failure to the read', async () => {
    let reads = 0;
    // Not a vi.fn: it would handle the rejection itself.
    const lost = () => {
      reads += 1;
      return Promise.reject(new Error('lost'));
    };
    render(
      <NextPage
        read={{ ...page({}), fetchNextPage: lost }}
        label="More"
        failure="More could not be loaded."
        listRef={{ current: null }}
      />,
    );
    expect(reads).toBe(0);
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(reads).toBe(1);
    // An unhandled rejection surfaces on the next task and fails the run.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
