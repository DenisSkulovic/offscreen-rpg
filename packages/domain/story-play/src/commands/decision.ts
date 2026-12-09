import { z } from 'zod';
import type { Actor } from '@offscreen/document-collections';
import type { Db } from '@offscreen/db';
import { decisionRequestSchema } from '../schemas/commands.js';
import { decisionEligibility } from './eligibility.js';
import { continuationAfter } from './records.js';
import {
  isLiveAuthority,
  rootLivePermissionBinding,
} from './live-binding.js';
import { commandSelectionDigest } from './quotes.js';
import { eligibilityRefusalCode, refuse } from './refusals.js';
import {
  acceptStoryCommand,
  commandFields,
  createFundedAdmission,
  type CommandDeps,
  type CommandResult,
} from './run-command.js';

export const decisionInputSchema = z.strictObject({
  ...commandFields,
  ...decisionRequestSchema.shape,
});

export type DecisionInput = z.input<typeof decisionInputSchema>;

/** Chooses one offered intention of the playable head. */
export async function admitDecision(
  db: Db,
  deps: CommandDeps,
  actor: Actor,
  request: unknown,
): Promise<CommandResult> {
  const parsed = decisionInputSchema.safeParse(request);
  if (!parsed.success) {
    return { status: 'refused', code: 'invalid_input' };
  }
  const { storyId, operationId, quoteToken, ...tuple } = parsed.data;
  return acceptStoryCommand(db, deps, {
    purpose: 'decision',
    tuple,
    actor,
    storyId,
    operationId,
    quoteToken,
    plan: async () => ({
      phase: 'continuation',
      admit: async (context) => {
        const { head, refusal } = await decisionEligibility(
          context.tx,
          storyId,
          tuple.expectedPublicationId,
          tuple.optionOrdinal,
        );
        if (refusal) {
          return refuse(eligibilityRefusalCode(refusal.reason));
        }
        if (!head) {
          throw new Error('head check passed without a head');
        }
        const livePermission =
          isLiveAuthority(deps) &&
          deps.liveAuthority.authorization.spendingPermission !== undefined
            ? (() => {
                const permission =
                  deps.liveAuthority.authorization.spendingPermission!;
                if (
                  permission.missionKind !== 'continuation' &&
                  permission.missionKind !== 'diagnostic'
                ) {
                  return refuse('live_permission_mismatch');
                }
                return rootLivePermissionBinding(deps, {
                  missionKey: operationId,
                  selectionDigest: commandSelectionDigest(storyId, {
                    purpose: 'decision',
                    tuple,
                  }),
                });
              })()
            : undefined;
        return createFundedAdmission(
          deps,
          { ...context, actorId: actor.userId },
          {
            storyId,
            admission: continuationAfter(head, tuple.optionOrdinal),
            livePermission,
          },
        );
      },
    }),
  });
}
