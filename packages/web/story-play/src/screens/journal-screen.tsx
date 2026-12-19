'use client';

import type { Option } from '@offscreen/story-play/renewal/schemas';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Button, Skeleton } from '@offscreen/design-system';
import { passagePagesOptions, storyViewOptions } from '../queries';

export interface JournalScreenProps {
  storyId: string;
  ownerTag: string;
}

export function JournalScreen({ storyId, ownerTag }: JournalScreenProps) {
  const pages = useInfiniteQuery(passagePagesOptions(ownerTag, storyId));
  // Observes a refusal already recorded for the whole story; it never reads.
  const story = useQuery({
    ...storyViewOptions(ownerTag, storyId),
    enabled: false,
  });
  const refused =
    story.data?.kind === 'refused' ||
    pages.data?.pages.some((page) => page.kind === 'refused');
  const passages =
    pages.data?.pages.flatMap((page) =>
      page.kind === 'page' ? page.items : [],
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
          {pages.isSuccess && passages.length === 0 && (
            <p>There are no passages yet.</p>
          )}
          <ol className="space-y-8">
            {passages.map((passage) => (
              // The past passage links back to this entry, so the place is kept.
              <li
                key={passage.number}
                id={`entry-${String(passage.number)}`}
                className="space-y-3"
              >
                <h2 className="font-semibold">
                  {passage.title ?? `Passage ${String(passage.number)}`}
                </h2>
                <p className="break-words whitespace-pre-wrap">
                  {passage.preview}
                </p>
                <InertOptions options={passage.options} />
                <Link
                  href={`/stories/${storyId}/history/${String(passage.number)}`}
                  className="underline"
                >
                  Open passage {passage.number}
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

/** A passage's options in the journal are text: nothing here can be chosen (SPW-28). */
function InertOptions({ options }: { options: readonly Option[] }) {
  if (options.length === 0) {
    return null;
  }
  return (
    <ul className="list-disc pl-6">
      {options.map((option) => (
        <li key={option.label}>
          {option.label}
          {option.risk ? ` (${option.risk})` : ''}
        </li>
      ))}
    </ul>
  );
}
