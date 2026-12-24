import type { ReactNode, Ref } from 'react';
import type { Passage as PassageData } from '@offscreen/story-play/schemas';

export interface PassageProps {
  passage: PassageData;
  headingRef?: Ref<HTMLHeadingElement>;
  /** Below the text; it never replaces or moves it. */
  illustration?: ReactNode;
}

/** The exact published text, as text; erased and corrupt content are never shown as empty. */
export function Passage({ passage, headingRef, illustration }: PassageProps) {
  const headingId = `passage-${String(passage.number)}`;
  return (
    <article aria-labelledby={headingId} className="max-w-prose space-y-4">
      <h2
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        className="text-lg font-semibold"
      >
        {passage.title ?? `Passage ${String(passage.number)}`}
      </h2>
      {passage.content === 'present' && (
        <p className="leading-relaxed wrap-break-word whitespace-pre-wrap">
          {passage.text}
        </p>
      )}
      {passage.content === 'erased' && <p>This passage has been erased.</p>}
      {passage.content === 'corrupt' && <p>This passage could not be read.</p>}
      {illustration}
    </article>
  );
}
