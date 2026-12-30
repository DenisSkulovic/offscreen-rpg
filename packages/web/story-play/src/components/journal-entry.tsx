import { TextLink } from '@offscreen/design-system';
import type { passagePageSchema } from '@offscreen/story-play/schemas';
import Link from 'next/link';
import type { z } from 'zod';
import { journalEntryId } from '../address';
import { InertOptions } from './inert-options';

interface JournalEntryProps {
  storyId: string;
  passage: z.infer<typeof passagePageSchema>['items'][number];
}

/** The past passage links back to this entry, so the place is kept. */
export function JournalEntry({ storyId, passage }: JournalEntryProps) {
  return (
    <li id={journalEntryId(passage.number)} className="space-y-3">
      <h2 dir="auto" className="font-semibold">
        {passage.title ?? `Passage ${String(passage.number)}`}
      </h2>
      <p dir="auto" className="wrap-break-word whitespace-pre-wrap">
        {passage.preview}
      </p>
      <InertOptions options={passage.options} />
      {(passage.pictures ?? 0) > 0 && (
        <p data-scenery className="text-sm text-muted-foreground">
          {passage.pictures === 1
            ? '1 picture'
            : `${String(passage.pictures)} pictures`}
        </p>
      )}
      {passage.ends && <p>The story ended here.</p>}
      <TextLink
        render={
          <Link
            href={`/stories/${storyId}/history/${String(passage.number)}`}
            prefetch={false}
          />
        }
      >
        Open passage {passage.number}
      </TextLink>
    </li>
  );
}
