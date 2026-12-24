'use client';

import { Button } from '@offscreen/design-system';
import type { StepState } from '@offscreen/story-play/schemas';
import type { Command } from '../hooks/use-command';
import { stepText } from '../story-text';

interface ContinuationPanelProps {
  step: StepState;
  command: Command;
}

/** The step from the current passage, or the opening, as the story view reports it. */
export function ContinuationPanel({ step, command }: ContinuationPanelProps) {
  return (
    <section aria-label="The next passage" className="space-y-2">
      <p>{stepText(step)}</p>
      {step.state === 'failed' && (
        <Button
          variant="outline"
          size="choice"
          pending={
            command.status === 'sending' && command.pressed?.kind === 'retry'
          }
          disabled={command.status !== 'idle'}
          onClick={() => {
            command.send({
              kind: 'retry',
              attemptId: step.retry.attemptId,
              maximum: step.retry.maximum,
            });
          }}
        >
          Try this step again
        </Button>
      )}
    </section>
  );
}
