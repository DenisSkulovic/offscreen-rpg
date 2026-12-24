import type { passagePageSchema } from '@offscreen/story-play/schemas';
import Link from 'next/link';
import type { z } from 'zod';
import { InertOptions } from './inert-options';

type Summary = z.infer<typeof passagePageSchema>['items'][number];

/** The past passage links back to this entry, so the place is kept. */
export function JournalEntry({
  storyId,
  passage,
}: Readonly<{ storyId: string; passage: Summary }>) {
  return (
    <li id={`entry-${String(passage.number)}`} className="space-y-3">
      <h2 className="font-semibold">
        {passage.title ?? `Passage ${String(passage.number)}`}
      </h2>
      <p className="wrap-break-word whitespace-pre-wrap">{passage.preview}</p>
      <InertOptions options={passage.options} />
      <Link
        href={`/stories/${storyId}/history/${String(passage.number)}`}
        className="underline"
      >
        Open passage {passage.number}
      </Link>
    </li>
  );
}
