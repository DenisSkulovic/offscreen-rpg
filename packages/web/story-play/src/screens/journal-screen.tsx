'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Button, Skeleton } from '@offscreen/design-system';
import { PastPassage } from '../components/past-passage';
import { publicationPagesOptions, storyViewOptions } from '../queries';

export interface JournalScreenProps {
  storyId: string;
  ownerTag: string;
}

export function JournalScreen({ storyId, ownerTag }: JournalScreenProps) {
  const pages = useInfiniteQuery(publicationPagesOptions(ownerTag, storyId));
  // Observes a refusal already recorded for the whole story; it never reads.
  const story = useQuery({
    ...storyViewOptions(ownerTag, storyId),
    enabled: false,
  });
  const refused =
    story.data?.kind === 'refused' ||
    pages.data?.pages.some((page) => page.kind === 'refused');
  const publications =
    pages.data?.pages.flatMap((page) =>
      page.kind === 'page' ? page.publications : [],
    ) ?? [];

  return (
    <main className="mx-auto max-w-prose space-y-6 p-4">
      <h1 className="text-xl font-semibold">Journal</h1>
      <nav aria-label="Story">
        <Link href={`/stories/${storyId}`} className="underline">
          Back to the current passage
        </Link>
      </nav>
      {refused ? (
        <p>This story is not available.</p>
      ) : (
        <>
          {pages.isPending && (
            <div role="status" aria-label="Loading the journal">
              <span className="sr-only">Loading the journal</span>
              <Skeleton className="h-40 w-full" />
            </div>
          )}
          {pages.isError && (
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
          )}
          {pages.isSuccess && publications.length === 0 && (
            <p>There are no passages yet.</p>
          )}
          <ol className="space-y-8">
            {publications.map((publication) => (
              // The past passage links back to this entry, so the place is kept.
              <li
                key={publication.id}
                id={`entry-${String(publication.sequence)}`}
                className="space-y-3"
              >
                <PastPassage publication={publication} />
                <Link
                  href={`/stories/${storyId}/history/${String(publication.sequence)}`}
                  className="underline"
                >
                  Open passage {publication.passageOrdinal}
                </Link>
              </li>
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
      )}
    </main>
  );
}
