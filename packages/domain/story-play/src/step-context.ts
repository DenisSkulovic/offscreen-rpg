import type { StepContext } from '@offscreen/storyteller';
import type { ConfigurationCapture } from '@offscreen/stories';
import type { StepPolicy } from './commands/shared.js';
import { CALLS_PER_STEP } from './limits.js';

/** What a continuation step starts from: the latest passage and the option the reader chose. */
export interface ContinuationInput {
  readonly latestPassage: string;
  readonly chosenOption: string;
}

/** The mission the step's first message is judged with beside its input. */
export const STEP_MISSION = 'story step';

/** SP-53: the chosen option as the next step is told it. */
export const chosenOptionText = (option: {
  readonly label: string;
  readonly risk?: string | undefined;
}): string =>
  option.risk === undefined
    ? option.label
    : `${option.label} (risk: ${option.risk})`;

/**
 * SP-53: the Storyteller's bounded orientation for one step, from the story's captured
 * configuration, the step's policy and the documents at hand. An opening has no continuation.
 */
export function stepContext(input: {
  readonly capture: Pick<ConfigurationCapture, 'direction' | 'references'>;
  readonly policy: Pick<StepPolicy, 'steps' | 'toolCalls' | 'tokens'>;
  readonly continuation: ContinuationInput | null;
  readonly atHand: StepContext['atHand'];
}): StepContext {
  const { capture, policy, continuation } = input;
  return {
    direction: capture.direction,
    task:
      continuation === null
        ? { kind: 'opening' }
        : { kind: 'continuation', ...continuation },
    atHand: input.atHand,
    references: capture.references.map((reference) => reference.alias),
    limits: {
      steps: policy.steps,
      toolCalls: policy.toolCalls,
      tokens: policy.tokens,
      callsPerStep: CALLS_PER_STEP,
    },
  };
}
