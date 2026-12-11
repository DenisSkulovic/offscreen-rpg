'use client';

import type { Command } from '../use-command';
import { PaidButton } from './paid-button';

export interface OpeningPanelProps {
  expectedFoundationId: string;
  command: Command;
  storyId: string;
  ownerTag: string;
}

/** A blocked opening: the control shows its maximum, and the click is the consent. */
export function OpeningPanel({
  expectedFoundationId,
  command,
  storyId,
  ownerTag,
}: OpeningPanelProps) {
  return (
    <section aria-label="Opening" className="space-y-2">
      <p>The opening has not started.</p>
      <PaidButton
        label="Start the opening"
        request={{ purpose: 'opening-start', tuple: { expectedFoundationId } }}
        command={command}
        storyId={storyId}
        ownerTag={ownerTag}
      />
    </section>
  );
}
