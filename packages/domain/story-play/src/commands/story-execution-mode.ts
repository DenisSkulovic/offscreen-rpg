import { and, eq } from 'drizzle-orm';
import { usageLane, usageOperation } from '@offscreen/usage/db';
import type { Db, Tx } from '@offscreen/db';
import { storyPlayAdmission } from '../db/tables/index.js';
import {
  executionModeSchema,
  type ExecutionMode,
} from '../schemas/selection.js';

export type StoryExecutionModeRead =
  | { readonly ok: true; readonly mode: ExecutionMode }
  | { readonly ok: false; readonly reason: string };

const refused = (reason: string): StoryExecutionModeRead => ({
  ok: false,
  reason,
});

/** The persisted execution mode on the story's base-sequence-zero admission. */
export async function readStoryExecutionMode(
  tx: Tx,
  storyId: string,
): Promise<StoryExecutionModeRead> {
  const [row] = await tx
    .select({ executionMode: storyPlayAdmission.executionMode })
    .from(storyPlayAdmission)
    .where(
      and(
        eq(storyPlayAdmission.storyId, storyId),
        eq(storyPlayAdmission.baseSequence, 0),
      ),
    )
    .limit(1);
  if (!row) {
    return refused('launch_missing');
  }
  const parsed = executionModeSchema.safeParse(row.executionMode);
  if (!parsed.success) {
    return refused('execution_mode_unknown');
  }
  return { ok: true, mode: parsed.data };
}

/** Usage identity for one funded attempt operation, including actor and expiry. */
export async function readOperationIdentity(
  db: Db | Tx,
  operationId: string,
): Promise<
  | {
      readonly transport: ExecutionMode;
      readonly routeId: string;
      readonly routeVersion: string;
      readonly priceDigest: string;
      readonly actorId: string;
      readonly expiresAt: string;
    }
  | undefined
> {
  const [row] = await db
    .select({
      transport: usageLane.transport,
      routeId: usageOperation.routeId,
      routeVersion: usageOperation.routeVersion,
      priceDigest: usageOperation.priceDigest,
      actorId: usageOperation.actorId,
      expiresAt: usageOperation.expiresAt,
    })
    .from(usageOperation)
    .innerJoin(usageLane, eq(usageLane.id, usageOperation.laneId))
    .where(eq(usageOperation.id, operationId));
  if (!row) {
    return undefined;
  }
  const transport = executionModeSchema.safeParse(row.transport);
  if (!transport.success) {
    return undefined;
  }
  return {
    transport: transport.data,
    routeId: row.routeId,
    routeVersion: row.routeVersion,
    priceDigest: row.priceDigest,
    actorId: row.actorId,
    expiresAt: row.expiresAt,
  };
}

/** Confirms the Usage row matches the configured policy for the story mode. */
export function routeIdentityMatchesPolicy(
  identity: {
    readonly routeId: string;
    readonly routeVersion: string;
    readonly priceDigest: string;
  },
  policy: {
    readonly routeId: string;
    readonly routeVersion: string;
    readonly priceDigest: string;
  },
): boolean {
  return (
    identity.routeId === policy.routeId &&
    identity.routeVersion === policy.routeVersion &&
    identity.priceDigest === policy.priceDigest
  );
}