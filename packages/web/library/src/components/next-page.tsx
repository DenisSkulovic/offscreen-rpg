'use client';

import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { Button, ReadFailure } from '@offscreen/design-system';

interface NextPageProps {
  read: Pick<
    UseInfiniteQueryResult,
    | 'hasNextPage'
    | 'isFetchingNextPage'
    | 'isFetchNextPageError'
    | 'fetchNextPage'
  >;
  label: string;
  failure: string;
}

/** Reads the next page of a list only when the reader asks (LW-16). */
export function NextPage({ read, label, failure }: NextPageProps) {
  if (read.isFetchNextPageError) {
    return (
      <ReadFailure
        title={failure}
        onRetry={() => read.fetchNextPage()}
        retrying={read.isFetchingNextPage}
      />
    );
  }
  if (!read.hasNextPage) {
    return null;
  }
  return (
    <>
      <Button
        variant="outline"
        pending={read.isFetchingNextPage}
        onClick={() => {
          // The failure shows through the read.
          read.fetchNextPage().catch(() => undefined);
        }}
      >
        {label}
      </Button>
      <span role="status" className="sr-only">
        {read.isFetchingNextPage && 'Loading…'}
      </span>
    </>
  );
}
