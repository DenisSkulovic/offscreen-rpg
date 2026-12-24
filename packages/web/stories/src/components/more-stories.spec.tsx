import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MoreStories } from './more-stories';

describe('MoreStories', () => {
  it('STW-8 offers only the retry after a failed next page', () => {
    render(
      <MoreStories
        hasMore
        failed
        loading={false}
        busy={false}
        onRetry={vi.fn()}
        onMore={vi.fn()}
      />,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Load more' }),
    ).not.toBeInTheDocument();
  });
});
