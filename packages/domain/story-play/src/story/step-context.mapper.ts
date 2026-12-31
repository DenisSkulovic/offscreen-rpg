import type { StepContext } from '@offscreen/storyteller';
import type { ConfigurationCapture } from '@offscreen/stories';
import type { StepPolicy } from './story-play.types.js';
import type { Scene } from '../schemas/look.schema.js';
import { CALLS_PER_STEP } from './story-limits.types.js';

/** What a continuation step starts from: the latest passage, its number and the chosen option. */
export interface ContinuationInput {
  readonly latestPassage: string;
  readonly latestNumber: number;
  /** None is neutral. */
  readonly latestScene: Scene | undefined;
  readonly chosenOption: string;
}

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
 * configuration, the step's policy and the documents at hand. A setup and an opening have no
 * continuation.
 */
export function stepContext(input: {
  readonly capture: Pick<ConfigurationCapture, 'direction'> & {
    readonly references: readonly Pick<
      ConfigurationCapture['references'][number],
      'alias'
    >[];
  };
  readonly policy: Pick<StepPolicy, 'steps' | 'toolCalls' | 'tokens'>;
  readonly continuation: ContinuationInput | null;
  /** Without a continuation: which step this is, if not the opening that writes documents too. */
  readonly stage?: 'setup' | 'opening-after-setup' | undefined;
  readonly atHand: StepContext['atHand'];
}): StepContext {
  const { capture, policy, continuation } = input;
  return {
    direction: capture.direction,
    task:
      continuation === null
        ? { kind: input.stage ?? 'opening' }
        : {
            kind: 'continuation',
            ...continuation,
            // SP-397: one line, in the form in which `submit` takes a scene.
            latestScene: JSON.stringify(continuation.latestScene ?? 'neutral'),
          },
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
