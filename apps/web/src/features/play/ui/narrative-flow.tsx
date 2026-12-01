'use client';

import type { Ref } from 'react';
import { usePassageArrival } from './passage-arrival';

/** Published prose in reading order. No page split and no cropped measure. */
export function NarrativeFlow({
  passageId,
  title,
  paragraphs,
  held = false,
  suppressArrival = false,
  headingRef,
  headingFocusable = false,
}: {
  passageId?: string | undefined;
  title?: string | null | undefined;
  paragraphs: readonly string[];
  /** A pending command is not a published arrival. */
  held?: boolean | undefined;
  /** The owning frame animates arrival; this leaf must not. */
  suppressArrival?: boolean | undefined;
  /** Heading ref for a frame that moves focus after arrival. */
  headingRef?: Ref<HTMLHeadingElement> | undefined;
  /** Programmatic focus target only (tabIndex -1). */
  headingFocusable?: boolean | undefined;
}) {
  const arrivalMark = usePassageArrival(passageId, 'fade', held);
  const arriving = suppressArrival ? false : arrivalMark;
  return (
    <div className="story-frame__narrative-flow" data-passage-id={passageId}>
      {title ? (
        <h1
          ref={headingRef}
          tabIndex={headingFocusable ? -1 : undefined}
          className="story-frame__passage-title"
          data-passage-enter={arriving ? 'true' : 'false'}
        >
          {title}
        </h1>
      ) : null}
      <div className="story-frame__passage">
        {paragraphs.map((paragraph, index) => (
          <p key={`${index}-${paragraph.slice(0, 24)}`}>{paragraph}</p>
        ))}
      </div>
    </div>
  );
}
