import { z } from 'zod';
import { requireAdmissible, requireModeOffered } from '../commands/admit.js';
import {
  Refused,
  refuse,
  type Actor,
  type Refusal,
  type Result,
  type StoryPlayConfig,
  type Tx,
} from '../commands/shared.js';
import { MODES, type Microusd } from '../schemas/shapes.js';
import { blockedReasonOf, type Blocked } from './story.js';

export interface StartOffer {
  readonly maximum: Microusd;
  readonly blocked?: Blocked;
}

const modeSchema = z.enum(MODES);

/**
 * SP-200: what a start would draw at most, and any reason it would be refused now, read before the
 * participant's first click. The maximum is the policy's cap, which the start's echo must meet
 * (SP-32). Nothing is admitted, reserved or changed (SP-98).
 */
export async function readStartOffer(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  requested: unknown,
): Promise<Result<StartOffer>> {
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
  const maximum = config.policy.opening[mode].cap;
  const blocked = await blockedReasonOf(tx, config, actor, {
    kind: 'opening',
    mode,
    maximum,
  });
  return blocked === undefined ? { maximum } : { maximum, blocked };
}
