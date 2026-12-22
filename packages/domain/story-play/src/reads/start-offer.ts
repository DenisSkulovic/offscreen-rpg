import { z } from 'zod';
import { requireModeOffered } from '../commands/admit.js';
import {
  Refused,
  refuse,
  type Refusal,
  type Result,
  type StoryPlayConfig,
} from '../commands/shared.js';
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
  try {
    requireModeOffered(config, mode);
  } catch (error) {
    if (error instanceof Refused) {
      return error.refusal satisfies Refusal;
    }
    throw error;
  }
  return { maximum: config.policy.opening[mode].cap };
}
