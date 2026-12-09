import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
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
