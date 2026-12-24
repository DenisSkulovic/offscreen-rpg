import type { Option, passagePageSchema } from '@offscreen/story-play/schemas';
import Link from 'next/link';
import type { z } from 'zod';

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
      <p className="break-words whitespace-pre-wrap">{passage.preview}</p>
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

/** A passage's options in the journal are text: nothing here can be chosen (SPW-28). */
function InertOptions({ options }: Readonly<{ options: readonly Option[] }>) {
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
