import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import { AuthorityDenied, requireCurrentParticipant } from '@offscreen/stories';
import type { Tx } from '@offscreen/db';
import { storyDiagnosticDesignation } from '../db/tables/index.js';
import { devCapabilities, type InspectionConfig } from './config.js';

/** An inspection opt-in that the deployment or allowlist does not permit. */
export class InspectionRefused extends Error {
  readonly code = 'inspection_not_permitted';
  constructor() {
    super('inspection not permitted');
    this.name = 'InspectionRefused';
  }
}

/**
 * The only creation path of a designation. It is called inside the launch
 * transaction, after the actor's own story has been created: the story relation
 * records no creator, so `actor` being the creator rests on that caller. A
 * refusal throws, so the whole launch rolls back.
 */
export async function designateInTransaction(
  tx: Tx,
  cfg: InspectionConfig,
  actor: Actor,
  storyId: string,
): Promise<void> {
  if (!devCapabilities(cfg, actor).inspect) {
    throw new InspectionRefused();
  }
  await tx.insert(storyDiagnosticDesignation).values({
    storyId,
    userId: actor.userId,
    grantedBy: actor.userId,
    purpose: 'development-inspection',
  });
}

/**
 * The authority check of every dev read, to run inside that read's transaction:
 * deployment and current allowlist, then the member row `FOR SHARE` with
 * `can_read`, then a designation that is neither revoked nor expired by the
 * database clock. Every failure is the same `AuthorityDenied`, which callers
 * conceal as not found.
 */
export async function requireInspector(
  tx: Tx,
  cfg: InspectionConfig,
  actor: Actor,
  storyId: string,
): Promise<{ readonly memberId: string; readonly purpose: string }> {
  if (!devCapabilities(cfg, actor).inspect) {
    throw new AuthorityDenied();
  }
  const { memberId } = await requireCurrentParticipant(tx, {
    storyId,
    userId: actor.userId,
    capability: 'read',
  });
  const [designation] = await tx
    .select({ purpose: storyDiagnosticDesignation.purpose })
    .from(storyDiagnosticDesignation)
    .where(
      and(
        eq(storyDiagnosticDesignation.storyId, storyId),
        eq(storyDiagnosticDesignation.userId, actor.userId),
        isNull(storyDiagnosticDesignation.revokedAt),
        or(
          isNull(storyDiagnosticDesignation.expiresAt),
          sql`${storyDiagnosticDesignation.expiresAt} > clock_timestamp()`,
        ),
      ),
    );
  if (!designation) {
    throw new AuthorityDenied();
  }
  return { memberId, purpose: designation.purpose };
}
