'use client';

import { useState } from 'react';
import { Button } from '@offscreen/design-system';
import type { Command } from '../use-command';
import { PaidButton } from './choice-list';

export type OpeningCostReviewProps = {
  expectedFoundationId: string;
  command: Command;
  storyId: string;
  ownerTag: string;
};

/** Exceptional recovery or development hold: review first, then a separate consent. */
export function OpeningCostReview({
  expectedFoundationId,
  command,
  storyId,
  ownerTag,
}: OpeningCostReviewProps) {
  const [reviewing, setReviewing] = useState(false);
  return (
    <section aria-label="Opening" className="space-y-2">
      <p>Foundations are ready. The opening has not started.</p>
      {reviewing ? (
        <PaidButton
          label="Start the opening"
          request={{
            purpose: 'opening-start',
            tuple: { expectedFoundationId },
          }}
          command={command}
          storyId={storyId}
          ownerTag={ownerTag}
        />
      ) : (
        <Button onClick={() => setReviewing(true)}>Review opening cost</Button>
      )}
    </section>
  );
}
