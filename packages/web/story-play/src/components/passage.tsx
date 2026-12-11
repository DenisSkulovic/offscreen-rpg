import type { Ref } from 'react';
import type { Publication } from '@offscreen/story-play/schemas';

export interface PassageProps {
  publication: Publication;
  headingRef?: Ref<HTMLHeadingElement>;
}

/** The exact published paragraphs, as text. */
export function Passage({ publication, headingRef }: PassageProps) {
  const headingId = `passage-${publication.id}`;
  return (
    <article aria-labelledby={headingId} className="max-w-prose space-y-4">
      <h2
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        className="text-lg font-semibold"
      >
        Passage {publication.passageOrdinal}
      </h2>
      {publication.paragraphs.map((paragraph) => (
        <p
          key={paragraph.id}
          className="leading-relaxed break-words whitespace-pre-wrap"
        >
          {paragraph.text}
        </p>
      ))}
    </article>
  );
}
