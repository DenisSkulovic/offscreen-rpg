import { and, count, desc, eq, max } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  storyPlayAdmission,
  storyPlayAttempt,
  type storyPlayStep,
  type storyPlayToolEffect,
  storyPublication,
} from '../db/tables/index.js';

/** Admissions of the story with their attempts and publication, newest first. */
export function readAttempts(
  tx: Tx,
  storyId: string,
  attemptId: string | undefined,
  limit: number,
) {
  return tx
    .select({
      admissionId: storyPlayAdmission.id,
      purpose: storyPlayAdmission.purpose,
      openingPolicy: storyPlayAdmission.openingPolicy,
      openingBlock: storyPlayAdmission.openingBlock,
      configurationRevision: storyPlayAdmission.configurationRevision,
      baseSequence: storyPlayAdmission.baseSequence,
      chosenOptionOrdinal: storyPlayAdmission.chosenOptionOrdinal,
      attemptId: storyPlayAttempt.id,
      attemptOrdinal: storyPlayAttempt.ordinal,
      status: storyPlayAttempt.status,
      startState: storyPlayAttempt.startState,
      heldReason: storyPlayAttempt.heldReason,
      failureCode: storyPlayAttempt.failureCode,
      publicationId: storyPublication.id,
      publicationAttemptId: storyPublication.attemptId,
      publicationSequence: storyPublication.sequence,
    })
    .from(storyPlayAdmission)
    .leftJoin(
      storyPlayAttempt,
      eq(storyPlayAttempt.admissionId, storyPlayAdmission.id),
    )
    .leftJoin(
      storyPublication,
      eq(storyPublication.admissionId, storyPlayAdmission.id),
    )
    .where(
      and(
        eq(storyPlayAdmission.storyId, storyId),
        attemptId === undefined
          ? undefined
          : eq(storyPlayAttempt.id, attemptId),
      ),
    )
    .orderBy(
      desc(storyPlayAdmission.baseSequence),
      desc(storyPlayAttempt.ordinal),
    )
    .limit(limit);
}

export async function recordedRows(
  tx: Tx,
  table: typeof storyPlayStep | typeof storyPlayToolEffect,
  attemptId: string,
): Promise<{ count: number; last: number }> {
  const [row] = await tx
    .select({ count: count(), last: max(table.ordinal) })
    .from(table)
    .where(eq(table.attemptId, attemptId));
  return { count: row?.count ?? 0, last: Number(row?.last ?? 0) };
}
