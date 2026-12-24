'use client';

import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { ActionButton } from '@offscreen/design-system';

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
  if (!read.hasNextPage) {
    return null;
  }
  return (
    <ActionButton
      variant="outline"
      size="default"
      status={statusOf(read)}
      pendingLabel="Loading…"
      failure={failure}
      onClick={() => {
        // The failure shows through the read.
        read.fetchNextPage().catch(() => undefined);
      }}
    >
      {label}
    </ActionButton>
  );
}

function statusOf(read: NextPageProps['read']) {
  if (read.isFetchingNextPage) {
    return 'pending';
  }
  return read.isFetchNextPageError ? 'failed' : 'idle';
}
