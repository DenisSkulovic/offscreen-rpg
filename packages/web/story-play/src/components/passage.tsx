import {
  paragraphsOf,
  type Passage as PassageData,
} from '@offscreen/story-play/schemas';
import dynamic from 'next/dynamic';
import type { Ref } from 'react';
import { useSeenPictures } from '../hooks/use-seen-pictures';
import type { PictureAsking } from './picture-slot';

/* Only a passage that offers pictures needs what draws them, so no other loads it. */
const PictureSlot = dynamic(
  async () => (await import('./picture-slot')).PictureSlot,
);

interface PassageProps {
  passage: PassageData;
  headingRef?: Ref<HTMLHeadingElement>;
  /** What a picture that the passage offers is asked for with. */
  asking?: PictureAsking;
}

/** The exact published text, as text; erased and corrupt content are never shown as empty. */
export function Passage({ passage, headingRef, asking }: PassageProps) {
  const headingId = `passage-${String(passage.number)}`;
  const pictures = useSeenPictures(passage);
  const paragraphs =
    passage.content === 'present' ? paragraphsOf(passage.text) : [];
  // A picture without a place, or behind the last paragraph, stands behind the text.
  const picturesAt = (place: number) =>
    asking &&
    pictures
      .filter(
        ({ picture }) =>
          Math.min(picture.place ?? paragraphs.length, paragraphs.length) ===
          place,
      )
      .map((seen) => (
        <PictureSlot
          key={`picture-${String(passage.number)}-${String(seen.picture.number)}`}
          {...seen}
          {...asking}
          passage={passage.number}
        />
      ));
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
      {picturesAt(0)}
      {paragraphs.flatMap((paragraph, index) => [
        <p
          key={`${String(index)}:${paragraph}`}
          dir="auto"
          className="leading-relaxed wrap-break-word whitespace-pre-wrap"
        >
          {paragraph}
        </p>,
        picturesAt(index + 1),
      ])}
      {passage.content === 'erased' && <p>This passage has been erased.</p>}
      {passage.content === 'corrupt' && <p>This passage could not be read.</p>}
    </article>
  );
}
