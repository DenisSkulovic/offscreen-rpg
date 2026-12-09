import { z } from 'zod';
import type { Actor } from '@offscreen/document-collections';
import type { Db } from '@offscreen/db';
import { openingStartRequestSchema } from '../schemas/commands.js';
import { openingStartEligibility } from './eligibility.js';
import { openingAfter } from './records.js';
import {
  acceptStoryCommand,
  commandFields,
  createFundedAdmission,
  type CommandDeps,
  type CommandResult,
} from './run-command.js';
import { eligibilityRefusalCode, refuse } from './refusals.js';

export const openingStartInputSchema = z.strictObject({
  ...commandFields,
  ...openingStartRequestSchema.shape,
});
export type OpeningStartInput = z.input<typeof openingStartInputSchema>;

/**
 * Starts the opening of a foundation that is held or blocked, under a fresh quote. A loser
 * of the one opening slot is refused before any Usage call.
 */
export async function admitOpeningStart(
  db: Db,
  deps: CommandDeps,
  actor: Actor,
  request: unknown,
): Promise<CommandResult> {
  const parsed = openingStartInputSchema.safeParse(request);
  if (!parsed.success) {
    return { status: 'refused', code: 'invalid_input' };
  }
  const { storyId, operationId, quoteToken, ...tuple } = parsed.data;
  return acceptStoryCommand(db, deps, {
    purpose: 'opening-start',
    tuple,
    actor,
    storyId,
    operationId,
    quoteToken,
    plan: async (tx, authority) => {
      if (authority.policy.initialization.transport === 'live') {
        return refuse('not_available');
      }
      const eligibility = await openingStartEligibility(tx, storyId);
      return {
        phase: 'opening',
        admit: async (context) => {
          const { head, refusal } = eligibility;
          if (refusal) {
            return refuse(eligibilityRefusalCode(refusal.reason));
          }
          if (!head) {
            throw new Error('head check passed without a head');
          }
          if (head.id !== tuple.expectedFoundationId) {
            return refuse('stale_head');
          }
          return createFundedAdmission(
            authority,
            { ...context, actorId: actor.userId },
            { storyId, admission: openingAfter(head) },
          );
        },
      };
    },
  });
}
