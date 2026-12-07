'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Button, Skeleton } from '@offscreen/design-system';
import { publicationSequenceSchema } from '@offscreen/story-play/schemas';
import { Passage } from '../components/passage';
import { publicationOptions, storyViewOptions } from '../queries';

export type PublicationScreenProps = {
  storyId: string;
  /** The route parameter, unparsed. */
  sequence: string;
  ownerTag: string;
};

export function PublicationScreen({
  storyId,
  sequence,
  ownerTag,
}: PublicationScreenProps) {
  const parsed = publicationSequenceSchema.safeParse(sequence);
  const read = useQuery({
    ...publicationOptions(ownerTag, storyId, parsed.data ?? 0),
    enabled: parsed.success,
  });
  const story = useQuery({
    ...storyViewOptions(ownerTag, storyId),
    enabled: false,
  });
  const refused =
    !parsed.success ||
    story.data?.kind === 'refused' ||
    read.data?.kind === 'refused';

  return (
    <main className="mx-auto max-w-prose space-y-6 p-4">
      <h1 className="text-xl font-semibold">Past passage</h1>
      <nav aria-label="Story" className="flex gap-4">
        <Link href={`/stories/${storyId}/history`} className="underline">
          Journal
        </Link>
        <Link href={`/stories/${storyId}`} className="underline">
          Back to Now
        </Link>
      </nav>
      {refused ? (
        <p>This passage is not available.</p>
      ) : read.data?.kind === 'publication' ? (
        <>
          <Passage publication={read.data.publication} />
          <ul aria-label="Options offered then" className="list-disc pl-5">
            {read.data.publication.offeredIntentions.map((intention) => (
              <li key={intention.ordinal}>{intention.label}</li>
            ))}
          </ul>
        </>
      ) : read.isError ? (
        <div>
          <p>The passage is unavailable right now.</p>
          <Button onClick={() => void read.refetch()}>Try again</Button>
        </div>
      ) : (
        <div role="status" aria-label="Loading the passage">
          <span className="sr-only">Loading the passage</span>
          <Skeleton className="h-40 w-full" />
        </div>
      )}
    </main>
  );
}
