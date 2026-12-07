import type { Tx } from '@offscreen/document-collections';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { storyMember } from './db/tables.js';
import { lockMember } from './stories/locks.js';

/** Thrown when the current member row does not grant the capability. */
export class AuthorityDenied extends Error {
  constructor() {
    super('authority denied');
    this.name = 'AuthorityDenied';
    // Agents recognizes a denial by this marker without importing a domain package.
    Object.defineProperty(this, Symbol.for('offscreen.authority-denied'), {
      value: true,
    });
  }
}

const inputSchema = z.strictObject({
  storyId: z.uuid(),
  userId: z.string().min(1).max(256),
  capability: z.enum(['read', 'play']),
});

export interface CurrentParticipant {
  readonly memberId: string;
  readonly canAdmin: boolean;
  readonly canRead: boolean;
  readonly canPlay: boolean;
}

/**
 * Serialization point for every model-facing read (R1-10): the member row is read
 * `FOR SHARE` (no story-root lock), so a committed removal is seen by every later
 * check and an in-flight check makes `removeMember` wait. Absent member, or a
 * missing capability, throws `AuthorityDenied`; the two are indistinguishable.
 */
export async function requireCurrentParticipant(
  tx: Tx,
  input: { storyId: string; userId: string; capability: 'read' | 'play' },
): Promise<CurrentParticipant> {
  const { storyId, userId, capability } = inputSchema.parse(input);
  return participantOf(
    await lockMember(tx, storyId, userId, 'share'),
    capability,
  );
}

/**
 * The same check as `requireCurrentParticipant` without a row lock, for a
 * `REPEATABLE READ` snapshot that must not hold locks while it waits or matches
 * (CHANGE "Read fence"). Authority is enforced by the locking effect transaction
 * before any result returns.
 */
export async function readCurrentParticipant(
  tx: Tx,
  input: { storyId: string; userId: string; capability: 'read' | 'play' },
): Promise<CurrentParticipant> {
  const { storyId, userId, capability } = inputSchema.parse(input);
  const [member] = await tx
    .select({
      id: storyMember.id,
      canAdmin: storyMember.canAdmin,
      canRead: storyMember.canRead,
      canPlay: storyMember.canPlay,
    })
    .from(storyMember)
    .where(
      and(eq(storyMember.storyId, storyId), eq(storyMember.userId, userId)),
    );
  return participantOf(member, capability);
}

function participantOf(
  member:
    | {
        id: string;
        canAdmin: boolean;
        canRead: boolean;
        canPlay: boolean;
      }
    | undefined,
  capability: 'read' | 'play',
): CurrentParticipant {
  if (!member || !(capability === 'read' ? member.canRead : member.canPlay))
    throw new AuthorityDenied();
  return {
    memberId: member.id,
    canAdmin: member.canAdmin,
    canRead: member.canRead,
    canPlay: member.canPlay,
  };
}
