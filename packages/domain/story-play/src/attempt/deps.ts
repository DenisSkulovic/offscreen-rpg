import type { StepInvoker } from '@offscreen/models/execution';
import type { ModelCallInput } from '@offscreen/model-execution';
import type { StoryPlayConfig } from '../story-play-config.types.js';
import type { AttemptContext } from './context.js';

/** What the composition root provides to run an attempt: money, route and the Storyteller's words. */
export interface AttemptDeps {
  readonly config: StoryPlayConfig;
  readonly invoker: Pick<StepInvoker, 'prepareWire' | 'invoke'>;
  readonly route: ModelCallInput['route'];
  readonly quote: ModelCallInput['quote'];
  readonly prices: ModelCallInput['prices'];
  /** SP-181: streamed model output for the preview (the model call returns whole, so each accepted result is offered once). */
  readonly preview?: (attemptId: string, text: string) => void | Promise<void>;
  /** The Storyteller's instructions and the first message, from the step's captured configuration. */
  readonly orientation: (
    context: AttemptContext,
  ) => Promise<{ readonly instructions: string; readonly userInput: string }>;
}
