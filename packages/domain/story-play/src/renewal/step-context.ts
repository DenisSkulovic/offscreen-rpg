import type { StepContext } from '@offscreen/storyteller';
import type { ConfigurationCapture } from '@offscreen/stories';
import type { StepPolicy } from './commands/shared.js';

/** What a continuation step starts from: the latest passage and the option the reader chose. */
export interface ContinuationInput {
  readonly latestPassage: string;
  readonly chosenOption: string;
}

/**
 * SP-53: the Storyteller's bounded orientation for one step, from the story's captured
 * configuration, the step's policy and the documents at hand. An opening has no continuation.
 */
export function stepContext(input: {
  readonly capture: Pick<
    ConfigurationCapture,
    'direction' | 'effectiveSettings' | 'references'
  >;
  readonly policy: StepPolicy;
  readonly continuation: ContinuationInput | null;
  readonly atHand: StepContext['atHand'];
}): StepContext {
  const { capture, policy, continuation } = input;
  return {
    direction: capture.direction,
    effectiveSettings: capture.effectiveSettings,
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
    },
  };
}
