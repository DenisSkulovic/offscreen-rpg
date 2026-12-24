import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { MoreStories } from './more-stories';

describe('MoreStories', () => {
  it('STW-8 offers only the retry after a failed next page', () => {
    render(
      <MoreStories
        hasMore
        failed
        loading={false}
        busy={false}
        onRetry={() => Promise.resolve()}
        onMore={() => Promise.resolve()}
      />,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Load more' }),
    ).not.toBeInTheDocument();
  });

  it('STW-8 Load more that fails leaves the failure to the read', async () => {
    let reads = 0;
    // Not a vi.fn: it would handle the rejection itself.
    const lost = () => {
      reads += 1;
      return Promise.reject(new Error('lost'));
    };
    render(
      <MoreStories
        hasMore
        failed={false}
        loading={false}
        busy={false}
        onRetry={lost}
        onMore={lost}
      />,
    );
    expect(reads).toBe(0);
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(reads).toBe(1);
    // An unhandled rejection surfaces on the next task and fails the run.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
