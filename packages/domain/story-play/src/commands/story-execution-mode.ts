import { and, eq } from 'drizzle-orm';
import { usageLane, usageOperation } from '@offscreen/usage/db';
import type { Db, Tx } from '@offscreen/db';
import { storyPlayAdmission } from '../db/tables/index.js';

/** The execution mode fixed on the story's first admission; undefined when the story is unknown. */
export async function readStoryExecutionMode(tx: Tx, storyId: string) {
  const [root] = await tx
    .select({ executionMode: storyPlayAdmission.executionMode })
    .from(storyPlayAdmission)
    .where(
      and(
        eq(storyPlayAdmission.storyId, storyId),
        eq(storyPlayAdmission.baseSequence, 0),
      ),
    );
  return root?.executionMode ?? undefined;
}

/** Usage identity for one funded attempt operation, including actor and expiry. */
export async function readOperationIdentity(db: Db | Tx, operationId: string) {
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
  return row;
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
