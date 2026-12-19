import type { Passage as PassageData } from '@offscreen/story-play/renewal/schemas';
import { Passage } from './passage';

/** A published passage as it was published; its options are text, nothing can be chosen. */
export function PastPassage({ passage }: Readonly<{ passage: PassageData }>) {
  return (
    <>
      <Passage passage={passage} />
      <ul aria-label="Options offered then" className="list-disc pl-5">
        {passage.options.map((option, index) => (
          <li key={`${String(index)}:${option.label}`}>{option.label}</li>
        ))}
      </ul>
    </>
  );
}
