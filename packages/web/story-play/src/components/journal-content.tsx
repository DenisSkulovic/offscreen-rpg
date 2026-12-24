'use client';

import type {
  InfiniteData,
  UseInfiniteQueryResult,
} from '@tanstack/react-query';
import { Button, Skeleton } from '@offscreen/design-system';
import type { PassagePage } from '../queries';
import { JournalEntry } from './journal-entry';

type Pages = UseInfiniteQueryResult<InfiniteData<PassagePage>>;

/** Loading, unavailable with its retry, empty, or the entries with older ones on request. */
export function JournalContent({
  storyId,
  pages,
}: Readonly<{ storyId: string; pages: Pages }>) {
  const passages =
    pages.data?.pages.flatMap((page) =>
      page.kind === 'page' ? page.items : [],
    ) ?? [];
  return (
    <>
      {pages.isPending && (
        <div role="status" aria-label="Loading the journal">
          <span className="sr-only">Loading the journal</span>
          <Skeleton className="h-40 w-full" />
        </div>
      )}
      {pages.isError && <Unavailable pages={pages} />}
      {pages.isSuccess && passages.length === 0 && (
        <p>There are no passages yet.</p>
      )}
      <ol className="space-y-8">
        {passages.map((passage) => (
          <JournalEntry
            key={passage.number}
            storyId={storyId}
            passage={passage}
          />
        ))}
      </ol>
      {pages.hasNextPage && (
        <Button
          disabled={pages.isFetchingNextPage}
          onClick={() => {
            pages.fetchNextPage().catch(() => undefined);
          }}
        >
          Load older
        </Button>
      )}
    </>
  );
}

function Unavailable({ pages }: Readonly<{ pages: Pages }>) {
  return (
    <div>
      <p>The journal is unavailable right now.</p>
      <Button
        onClick={() => {
          // A click during a read joins it instead of restarting it.
          const read = pages.isFetchNextPageError
            ? pages.fetchNextPage({ cancelRefetch: false })
            : pages.refetch({ cancelRefetch: false });
          read.catch(() => undefined);
        }}
      >
        Try again
      </Button>
    </div>
  );
}
