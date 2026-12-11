'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { publicationSequenceSchema } from '@offscreen/story-play/schemas';
import { PublicationPassageContent } from '../components/publication-passage-content';
import { publicationOptions, storyViewOptions } from '../queries';

/** The journal entry a passage was opened from, so the journal keeps its place. */
const entryHash = (sequence: number | undefined) =>
  sequence === undefined ? '' : `#entry-${String(sequence)}`;

export interface PublicationScreenProps {
  storyId: string;
  /** The route parameter, unparsed. */
  sequence: string;
  ownerTag: string;
}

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
        <Link
          href={`/stories/${storyId}/history${entryHash(parsed.data)}`}
          className="underline"
        >
          Journal
        </Link>
        <Link href={`/stories/${storyId}`} className="underline">
          Back to the current passage
        </Link>
      </nav>
      <PublicationPassageContent
        refused={refused}
        data={read.data}
        isError={read.isError}
        onRetry={() => {
          read.refetch({ cancelRefetch: false }).catch(() => undefined);
        }}
      />
    </main>
  );
}
