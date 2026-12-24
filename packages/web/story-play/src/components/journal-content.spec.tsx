import {
  infiniteQueryOptions,
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
} from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PassagePage } from '../queries';
import { JournalContent } from './journal-content';

const failing = infiniteQueryOptions({
  queryKey: ['failing'],
  queryFn: (): Promise<PassagePage> => Promise.reject(new Error('down')),
  initialPageParam: '',
  getNextPageParam: () => undefined,
});

function Failing() {
  const pages = useInfiniteQuery(failing);
  return <JournalContent storyId="s" pages={pages} />;
}

describe('JournalContent', () => {
  it('SPW-31 a failed journal is not shown as empty', async () => {
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <Failing />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText('The journal is unavailable right now.'),
    ).toBeVisible();
    expect(
      screen.queryByText('There are no passages yet.'),
    ).not.toBeInTheDocument();
  });
});
