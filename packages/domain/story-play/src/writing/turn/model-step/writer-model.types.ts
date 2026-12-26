import type { ModelCallInput } from '@offscreen/model-execution';
import type { StepInvocationService } from '@offscreen/models/execution';
import type { Mode } from '../../../story/story-play.types.js';

/** The model that writes in one mode: how it is called, where its cost is booked and what it costs. */
export interface WriterModel {
  readonly invoker: Pick<StepInvocationService, 'prepareWire' | 'invoke'>;
  readonly route: ModelCallInput['route'];
  readonly quote: ModelCallInput['quote'];
  /** The output limit `quote` is priced at (SP-241). */
  readonly maxOutputTokens: number;
  readonly prices: ModelCallInput['prices'];
}

/** The modes this Worker can write in. */
export type WriterModels = Readonly<Partial<Record<Mode, WriterModel>>>;
