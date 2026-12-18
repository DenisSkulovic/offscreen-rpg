import { and, count, eq } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import { z } from 'zod';
import type { Db, Tx } from '@offscreen/db';
import { storyMember } from './db/tables.js';
import { lockMember, lockStory } from './stories/locks.js';
import {
  NOT_AVAILABLE,
  type InvalidInput,
  type NotAvailable,
} from './stories/results.js';
import { actorSchema, issuesOf } from './stories/schemas.js';

export type MemberResult =
  | { readonly kind: 'removed' | 'updated' }
  | { readonly kind: 'last-admin' }
  | NotAvailable
  | InvalidInput;

const targetSchema = z.strictObject({
  storyId: z.uuid(),
  userId: z.string().min(1).max(256),
});
const capabilitiesSchema = targetSchema
  .extend({
    canAdmin: z.boolean(),
    canRead: z.boolean(),
    canPlay: z.boolean(),
  })
  .strict();

/**
 * Shared prefix: story root FOR NO KEY UPDATE (the row is never deleted or re-keyed, so FK key-share writers elsewhere do not conflict), then the actor's member row (current
 * admin authority, re-read under the lock), then the target's member row FOR
 * UPDATE. Every administrative member change holds the story root, so two such
 * calls cannot deadlock on member rows; read checks only share-lock member rows.
 */
async function withAdmin(
  db: Db,
  actor: Actor,
  storyId: string,
  userId: string,
  apply: (
    tx: Tx,
    target: NonNullable<Awaited<ReturnType<typeof lockMember>>>,
  ) => Promise<MemberResult>,
): Promise<MemberResult> {
  return db.transaction(async (tx) => {
    if (!(await lockStory(tx, storyId, 'no key update'))) {
      return NOT_AVAILABLE;
    }
    const admin = await lockMember(tx, storyId, actor.userId, 'update');
    if (!admin?.canAdmin) {
      return NOT_AVAILABLE;
    }
    const target =
      userId === actor.userId
        ? admin
        : await lockMember(tx, storyId, userId, 'update');
    if (!target) {
      return NOT_AVAILABLE;
    }
    return apply(tx, target);
  });
}

/** Admins other than the (admin) target. */
async function otherAdmins(tx: Tx, storyId: string) {
  const [row] = await tx
    .select({ n: count() })
    .from(storyMember)
    .where(
      and(eq(storyMember.storyId, storyId), eq(storyMember.canAdmin, true)),
    );
  return (row?.n ?? 0) - 1;
}

/** Removes a member; the last admin cannot be removed. */
export async function removeMember(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<MemberResult> {
  const trusted = actorSchema.safeParse(actor);
  const parsed = targetSchema.safeParse(input);
  if (!trusted.success) {
    return { kind: 'invalid-input', issues: issuesOf(trusted.error) };
  }
  if (!parsed.success) {
    return { kind: 'invalid-input', issues: issuesOf(parsed.error) };
  }
  const { storyId, userId } = parsed.data;
  return withAdmin(db, actor, storyId, userId, async (tx, target) => {
    if (target.canAdmin && (await otherAdmins(tx, storyId)) < 1) {
      return { kind: 'last-admin' };
    }
    await tx.delete(storyMember).where(eq(storyMember.id, target.id));
    return { kind: 'removed' };
  });
}

/** Sets a member's three capabilities; the last admin cannot lose `can_admin`. */
export async function setCapabilities(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<MemberResult> {
  const trusted = actorSchema.safeParse(actor);
  const parsed = capabilitiesSchema.safeParse(input);
  if (!trusted.success) {
    return { kind: 'invalid-input', issues: issuesOf(trusted.error) };
  }
  if (!parsed.success) {
    return { kind: 'invalid-input', issues: issuesOf(parsed.error) };
  }
  const { storyId, userId, canAdmin, canRead, canPlay } = parsed.data;
  return withAdmin(db, actor, storyId, userId, async (tx, target) => {
    if (target.canAdmin && !canAdmin && (await otherAdmins(tx, storyId)) < 1) {
      return { kind: 'last-admin' };
    }
    await tx
      .update(storyMember)
      .set({ canAdmin, canRead, canPlay })
      .where(eq(storyMember.id, target.id));
    return { kind: 'updated' };
  });
}
