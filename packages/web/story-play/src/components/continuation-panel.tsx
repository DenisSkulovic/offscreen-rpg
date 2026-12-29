'use client';

import type { StepState } from '@offscreen/story-play/schemas';
import type { RefObject } from 'react';
import type { Command } from '../hooks/use-command';
import { stepText } from '../story-text';
import { CommandButton } from './command-button';

interface StepStatusProps {
  step: StepState;
  command: Command;
  /** Takes the focus from the retry when it goes. */
  areaRef: RefObject<HTMLElement | null>;
  written?: 'passage' | 'setup';
  /** The id of the words that say what the retry waits for, while it has to. */
  heldBy?: string | undefined;
}

/** A step as the story view reports it: what is being written, or why it failed and its retry. */
export function StepStatus({
  step,
  command,
  areaRef,
  written = 'passage',
  heldBy,
}: StepStatusProps) {
  const retry = step.state === 'failed' ? step.retry : undefined;
  return (
    <>
      <p>{stepText(step, written)}</p>
      {retry && (
        <CommandButton
          variant="outline"
          command={command}
          body={{
            kind: 'retry',
            attemptId: retry.attemptId,
            maximum: retry.maximum,
          }}
          areaRef={areaRef}
          heldBy={heldBy}
        >
          Try this step again
        </CommandButton>
      )}
    </>
  );
}

/** The step from the current passage, or the opening. */
export function ContinuationPanel(
  props: Omit<StepStatusProps, 'written' | 'heldBy'>,
) {
  return (
    <section aria-label="The next passage" className="space-y-2">
      <StepStatus {...props} />
    </section>
  );
}
