'use client';

import type { Command } from '../use-command';
import { PaidButton } from './choice-list';

export type RetryPanelProps = {
  expectedAttemptId: string;
  command: Command;
  storyId: string;
  ownerTag: string;
};

/** Rendered only when the server offers a retry. */
export function RetryPanel({
  expectedAttemptId,
  command,
  storyId,
  ownerTag,
}: RetryPanelProps) {
  return (
    <section aria-label="Retry" className="space-y-2">
      <p>Writing did not finish. You can try again.</p>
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
