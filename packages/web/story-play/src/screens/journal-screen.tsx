'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Button, Skeleton } from '@offscreen/design-system';
import { Passage } from '../components/passage';
import { publicationPagesOptions, storyViewOptions } from '../queries';

export type JournalScreenProps = { storyId: string; ownerTag: string };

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
          Back to Now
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
                onClick={() =>
                  void (pages.isFetchNextPageError
                    ? pages.fetchNextPage()
                    : pages.refetch())
                }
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
              <li key={publication.id} className="space-y-3">
                <Passage publication={publication} />
                {/* Historical options are text: nothing here can be chosen. */}
                <ul
                  aria-label="Options offered then"
                  className="list-disc pl-5"
                >
                  {publication.offeredIntentions.map((intention) => (
                    <li key={intention.ordinal}>{intention.label}</li>
                  ))}
                </ul>
                <Link
                  href={`/stories/${storyId}/history/${publication.sequence}`}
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
              onClick={() => void pages.fetchNextPage()}
            >
              Load older
            </Button>
          )}
        </>
      )}
    </main>
  );
}
