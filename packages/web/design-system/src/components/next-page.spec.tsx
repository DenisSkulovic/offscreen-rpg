import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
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
  fetchNextPage: vi.fn(() => Promise.resolve({ hasNextPage: true })),
  ...state,
});

function List({ read }: { read: ReturnType<typeof page> }) {
  const listRef = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <h2 ref={listRef} tabIndex={-1}>
        Stories
      </h2>
      <NextPage
        read={read}
        label="More"
        failure="More could not be loaded."
        listRef={listRef}
      />
      <button type="button">Elsewhere</button>
    </>
  );
}
const more = () => screen.getByRole('button', { name: 'More' });

describe('NextPage', () => {
  it('DS-53 reads the next page only when asked, and is absent without one', async () => {
    const read = page({});
    const view = render(<List read={read} />);
    expect(read.fetchNextPage).not.toHaveBeenCalled();
    more().focus();
    await userEvent.keyboard('{Enter}');
    expect(read.fetchNextPage).toHaveBeenCalledTimes(1);
    view.rerender(<List read={page({ hasNextPage: false })} />);
    expect(
      screen.queryByRole('button', { name: 'More' }),
    ).not.toBeInTheDocument();
  });

  it('DS-53 announces the wait, keeps the focus and ignores presses meanwhile', async () => {
    const read = page({});
    const view = render(<List read={read} />);
    const status = screen.getByRole('status');
    const button = more();
    button.focus();
    view.rerender(<List read={{ ...read, isFetchingNextPage: true }} />);
    expect(status).toHaveTextContent('Loading…');
    await userEvent.keyboard('{Enter}');
    expect(button).toHaveFocus();
    expect(read.fetchNextPage).not.toHaveBeenCalled();
  });

  it('DS-53 a page that failed is an alert, until the same button tries again', async () => {
    // Not a vi.fn: it would handle the rejection itself.
    const fetchNextPage = () => Promise.reject(new Error('lost'));
    const failed = { ...page({ isFetchNextPageError: true }), fetchNextPage };
    const list = (read: Omit<typeof failed, 'fetchNextPage'>) => (
      <NextPage
        read={{ ...read, fetchNextPage }}
        label="More"
        failure="More could not be loaded."
        listRef={{ current: null }}
      />
    );
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const view = render(list(failed));
    const button = more();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'More could not be loaded.',
    );
    await userEvent.click(button);
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    // The read stays failed until its retry is answered.
    view.rerender(list({ ...failed, isFetchingNextPage: true }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(more()).toBe(button);
  });

  it.each([
    { place: 'the button', focused: 'More', next: 'Stories' },
    { place: 'elsewhere', focused: 'Elsewhere', next: 'Elsewhere' },
  ])(
    'DS-53 with the focus on $place, the last page leaves it on $next',
    async ({ focused, next }) => {
      const last = Promise.withResolvers<{ hasNextPage: boolean }>();
      render(
        <List
          read={{ ...page({}), fetchNextPage: vi.fn(() => last.promise) }}
        />,
      );
      await userEvent.click(more());
      screen.getByRole('button', { name: focused }).focus();
      last.resolve({ hasNextPage: false });
      await vi.waitFor(() => {
        expect(document.activeElement).toHaveTextContent(next);
      });
    },
  );

  it('DS-53 the focus goes to the list also when the button is gone before the answer is', async () => {
    const last = Promise.withResolvers<{ hasNextPage: boolean }>();
    const read = { ...page({}), fetchNextPage: vi.fn(() => last.promise) };
    const view = render(<List read={read} />);
    await userEvent.click(more());
    view.rerender(<List read={{ ...read, hasNextPage: false }} />);
    last.resolve({ hasNextPage: false });
    await vi.waitFor(() => {
      expect(screen.getByRole('heading')).toHaveFocus();
    });
  });
});
