import { z } from 'zod';
import { modeRefusal } from '../admitting-an-attempt/attempt-admission.rules.js';
import { refuse } from '../refusal.mapper.js';
import type { Result } from '../story-play.types.js';
import type { StoryPlayConfig } from '../story-play-config.types.js';
import { MODES, type Microusd } from '../schemas/shapes.js';

export interface StartOffer {
  readonly maximum: Microusd;
}

const modeSchema = z.enum(MODES);

/**
 * SP-200: what a start would draw at most, read before the participant's first click. The
 * maximum is the policy's cap, which the start's echo must meet (SP-32). Nothing is admitted,
 * reserved or changed (SP-98).
 */
export function readStartOffer(
  config: StoryPlayConfig,
  requested: unknown,
): Result<StartOffer> {
  const parsed = modeSchema.safeParse(requested);
  if (!parsed.success) {
    return refuse('invalid_input');
  }
  const mode = parsed.data;
  const refusal = modeRefusal(config, mode);
  if (refusal !== undefined) {
    return refusal;
  }
  return { maximum: config.policy.opening[mode].cap };
}
