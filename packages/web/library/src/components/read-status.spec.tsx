import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Loading, NextPage, ReadFailure } from './read-status';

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
    <NextPage read={read} label="More" failure="More could not be read" />,
  );

describe('read status', () => {
  it('LW-11 announces what is loading', () => {
    render(<Loading label="Loading the documents" />);
    expect(
      screen.getByRole('status', { name: 'Loading the documents' }),
    ).toHaveTextContent('Loading the documents…');
  });

  it('LW-12 a failed read is an alert whose retry is off while it runs', async () => {
    const onRetry = vi.fn(() => Promise.resolve());
    const view = render(
      <ReadFailure title="No read" onRetry={onRetry} isRetrying={false} />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('No read');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    view.rerender(<ReadFailure title="No read" onRetry={onRetry} isRetrying />);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDisabled();
  });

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

  it('LW-11 LW-16 says a further page is loading and takes no second request', () => {
    show(page({ isFetchingNextPage: true }));
    expect(screen.getByRole('button', { name: 'Loading…' })).toBeDisabled();
  });

  it('LW-12 LW-16 a further page that failed is an alert with its own retry', async () => {
    const read = page({ isFetchNextPageError: true });
    show(read);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'More could not be read',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(read.fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it('LW-12 a retry that fails again leaves the failure to the read', async () => {
    let reads = 0;
    // Not a vi.fn: it would handle the rejection itself.
    const lost = () => {
      reads += 1;
      return Promise.reject(new Error('lost'));
    };
    render(<ReadFailure title="No read" onRetry={lost} isRetrying={false} />);
    expect(reads).toBe(0);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reads).toBe(1);
    // An unhandled rejection surfaces on the next task and fails the run.
    await new Promise((resolve) => setTimeout(resolve, 0));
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
        failure="More could not be read"
      />,
    );
    expect(reads).toBe(0);
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(reads).toBe(1);
    // An unhandled rejection surfaces on the next task and fails the run.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
