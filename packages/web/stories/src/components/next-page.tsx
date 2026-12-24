'use client';

import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import type { RefObject } from 'react';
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
  /** Where the focus goes when the last page takes the button away. */
  listRef: RefObject<HTMLElement | null>;
}

/** Reads the next page of a list only when the participant asks (STW-7). */
export function NextPage({ read, label, failure, listRef }: NextPageProps) {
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
      onClick={(event) => {
        const button = event.currentTarget;
        read
          .fetchNextPage()
          .then(({ hasNextPage }) => {
            if (!hasNextPage && document.activeElement === button) {
              listRef.current?.focus();
            }
          })
          // The failure shows through the read.
          .catch(() => undefined);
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
