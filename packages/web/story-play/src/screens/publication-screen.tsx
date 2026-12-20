'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { z } from 'zod';
import { PassageContent } from '../components/passage-content';
import { passagePollDelay } from '../live/use-progress-fallback';
import { passageOptions, storyViewOptions } from '../queries';

/** The journal entry a passage was opened from, so the journal keeps its place. */
const entryHash = (number: number | undefined) =>
  number === undefined ? '' : `#entry-${String(number)}`;

const numberSchema = z.coerce.number().int().min(1);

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
  const parsed = numberSchema.safeParse(sequence);
  const read = useQuery({
    ...passageOptions(ownerTag, storyId, parsed.data ?? 0),
    enabled: parsed.success,
    refetchInterval: passagePollDelay,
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
      <PassageContent
        storyId={storyId}
        ownerTag={ownerTag}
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
