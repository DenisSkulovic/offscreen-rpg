'use client';

import type { Command } from '../use-command';
import { PaidButton } from './paid-button';

export interface RetryPanelProps {
  expectedAttemptId: string;
  command: Command;
  storyId: string;
  ownerTag: string;
}

/** Rendered only when the server offers a retry. */
export function RetryPanel({
  expectedAttemptId,
  command,
  storyId,
  ownerTag,
}: RetryPanelProps) {
  return (
    <section aria-label="Retry" className="space-y-2">
      <p>The same step can be tried again.</p>
      <PaidButton
        label="Retry"
        request={{ purpose: 'retry', tuple: { expectedAttemptId } }}
        command={command}
        storyId={storyId}
        ownerTag={ownerTag}
      />
    </section>
  );
}
