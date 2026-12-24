import type { Passage as PassageData } from '@offscreen/story-play/schemas';
import { Illustration } from './illustration';
import { InertOptions } from './inert-options';
import { Passage } from './passage';

/** A published passage as it was published; its options are text, nothing can be chosen, but its illustration can be asked for (SPW-47). */
export function PastPassage({
  storyId,
  ownerTag,
  passage,
}: Readonly<{ storyId: string; ownerTag: string; passage: PassageData }>) {
  return (
    <>
      <Passage
        passage={passage}
        illustration={
          <Illustration
            storyId={storyId}
            ownerTag={ownerTag}
            passage={passage.number}
            illustration={passage.illustration}
            disabled={false}
          />
        }
      />
      <InertOptions options={passage.options} />
    </>
  );
}
