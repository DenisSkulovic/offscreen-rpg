import type { Passage as PassageData } from '@offscreen/story-play/schemas';
import type { Ref } from 'react';

interface PassageProps {
  passage: PassageData;
  headingRef?: Ref<HTMLHeadingElement>;
}

/** The exact published text, as text; erased and corrupt content are never shown as empty. */
export function Passage({ passage, headingRef }: PassageProps) {
  const headingId = `passage-${String(passage.number)}`;
  return (
    <article aria-labelledby={headingId} className="space-y-4">
      <h2
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        dir="auto"
        className="text-lg font-semibold"
      >
        {passage.title ?? `Passage ${String(passage.number)}`}
      </h2>
      {passage.content === 'present' &&
        paragraphsOf(passage.text).map((paragraph, index) => (
          <p
            key={`${String(index)}:${paragraph}`}
            dir="auto"
            className="leading-relaxed wrap-break-word whitespace-pre-wrap"
          >
            {paragraph}
          </p>
        ))}
      {passage.content === 'erased' && <p>This passage has been erased.</p>}
      {passage.content === 'corrupt' && <p>This passage could not be read.</p>}
    </article>
  );
}

/** Blank lines separate paragraphs; a single line break belongs to its paragraph and stays in it. */
const paragraphsOf = (text: string) =>
  text.split(/\r?\n(?:[^\S\n]*\n)+/).filter((paragraph) => paragraph !== '');
