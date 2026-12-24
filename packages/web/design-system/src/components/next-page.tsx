'use client';

import type { RefObject } from 'react';

import { ActionButton } from './action-button';

interface NextPageProps {
  /** The state of a paged read, such as TanStack Query's infinite query. */
  read: {
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    isFetchNextPageError: boolean;
    fetchNextPage: () => Promise<{ hasNextPage: boolean }>;
  };
  label: string;
  failure: string;
  /** Where the focus goes when the last page takes the button away. */
  listRef: RefObject<HTMLElement | null>;
}

/** Reads one more page of a list, only when asked (DS-53). */
function NextPage({ read, label, failure, listRef }: NextPageProps) {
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
            // Once the button is gone, the focus it had is on the body.
            const held = button.isConnected ? button : document.body;
            if (!hasNextPage && document.activeElement === held) {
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

export { NextPage };
