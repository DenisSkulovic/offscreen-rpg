'use client';

import { stepText } from '../story-text';
import type { Command } from '../use-command';
import type { StepState } from '@offscreen/story-play/renewal/schemas';
import { PaidButton } from './paid-button';

export interface ContinuationPanelProps {
  step: StepState;
  command: Command;
}

/** The step from the current passage, or the opening, as the story view reports it. */
export function ContinuationPanel({ step, command }: ContinuationPanelProps) {
  return (
    <section aria-label="The next passage" className="space-y-2">
      <p>{stepText(step)}</p>
      {step.state === 'failed' && (
        <PaidButton
          label="Try this step again"
          maximum={step.retry.maximum}
          disabled={command.blocked}
          onSend={() => {
            command.send({
              kind: 'retry',
              attemptId: step.retry.attemptId,
              maximum: step.retry.maximum,
            });
          }}
        />
      )}
    </section>
  );
}
