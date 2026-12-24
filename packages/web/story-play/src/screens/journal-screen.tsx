'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { JournalContent } from '../components/journal-content';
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
        <JournalContent storyId={storyId} pages={pages} />
      )}
    </main>
  );
}
