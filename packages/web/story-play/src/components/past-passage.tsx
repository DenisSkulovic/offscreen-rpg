import type { Publication } from '@offscreen/story-play/schemas';
import { Passage } from './passage';

/** A published passage as it was published; its options are text, nothing can be chosen. */
export function PastPassage({
  publication,
}: Readonly<{ publication: Publication }>) {
  return (
    <>
      <Passage publication={publication} />
      <ul aria-label="Options offered then" className="list-disc pl-5">
        {publication.offeredIntentions.map((intention) => (
          <li key={intention.ordinal}>{intention.label}</li>
        ))}
      </ul>
    </>
  );
}
