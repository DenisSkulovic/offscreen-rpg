import { eq, sql } from 'drizzle-orm';
import { AuthorityDenied } from '@offscreen/stories';
import {
  financeTransaction,
  publicationClearance,
  type ClearanceBlock,
} from '@offscreen/usage/composition';
import { usageOperation } from '@offscreen/usage/db';
import type { Db, Tx } from '@offscreen/db';
import { commitPublication, type PublicationResult } from './commit.js';
import {
  preparePublication,
  PublicationRefusal,
  type PreparedPublication,
  type PublicationRefusalCode,
} from './prepare.js';

/**
 * The publication of a generated attempt, inside the caller's transaction: the prepared
 * value must be this attempt's, then `commitPublication` requires it sealed, with the exact
 * executor and sealed digest. It checks no financial clearance: that is `publishAttempt`'s
 * job, so this is not exported from the package.
 */
export async function publishGenerated(
  tx: Tx,
  input: {
    readonly attemptId: string;
    readonly executorRef: string;
    readonly prepared: PreparedPublication;
  },
): Promise<PublicationResult> {
  if (input.prepared.attemptId !== input.attemptId) {
    throw new PublicationRefusal('foreign-admission');
  }
  return commitPublication(tx, {
    prepared: input.prepared,
    provenance: 'generated',
    executorRef: input.executorRef,
  });
}

export interface PublishAttemptDeps {
  /** The two halves of publication; replaced only by unit tests. Clearance has no replacement. */
  readonly prepare?: typeof preparePublication;
  readonly publish?: typeof publishGenerated;
}

export type PublishedAttempt =
  | {
      readonly kind: 'published';
      readonly publicationId: string;
      readonly sequence: number;
      readonly replayed: boolean;
    }
  /** Finance is not clear; the seal is kept. */
  | { readonly kind: 'blocked'; readonly reason: ClearanceBlock }
  /** The publication body refused and rolled back. */
  | { readonly kind: 'refused'; readonly code: PublicationRefusalCode }
  /** The transaction was denied before commit; nothing was written. */
  | { readonly kind: 'not_committed'; readonly reason: string }
  /** The commit was not acknowledged and no publication is visible: call again. */
  | { readonly kind: 'commit_unknown' };

/**
 * Publishes a sealed attempt (DUR §8): prepare outside, then under the finance lock the
 * clearance of the attempt's own operation, then the publication body. It makes no
 * financial write and never regenerates. Lock order: finance, then the body's story root,
 * member, content scope, collection root and attempt.
 */
export async function publishAttempt(
  db: Db,
  input: { readonly attemptId: string; readonly executorRef: string },
  deps: PublishAttemptDeps = {},
): Promise<PublishedAttempt> {
  const prepare = deps.prepare ?? preparePublication;
  const publish = deps.publish ?? publishGenerated;

  const attempt = await db.transaction(async (tx) => {
    const { rows } = await tx.execute<{
      status: string;
      executor_ref: string | null;
      admission_id: string;
      usage_operation_id: string | null;
    }>(sql`
      select status, executor_ref, admission_id, usage_operation_id
      from story_play_attempt where id = ${input.attemptId}`);
    const row = rows[0];
    if (row === undefined || row.executor_ref !== input.executorRef) {
      throw new AuthorityDenied();
    }
    const operationId = row.usage_operation_id;
    if (operationId === null) {
      throw new Error('story play attempt has no funded operation');
    }
    const [operation] = await tx
      .select({ actorId: usageOperation.actorId })
      .from(usageOperation)
      .where(eq(usageOperation.id, operationId));
    if (!operation) {
      throw new Error('story play operation is missing');
    }
    return {
      status: row.status,
      admissionId: row.admission_id,
      operationId,
      userId: operation.actorId,
    };
  });

  const readBack = (): Promise<PublishedAttempt | undefined> =>
    db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ id: string; sequence: number }>(sql`
        select id, sequence from story_publication
        where admission_id = ${attempt.admissionId}`);
      const row = rows[0];
      return row === undefined
        ? undefined
        : {
            kind: 'published',
            publicationId: row.id,
            sequence: Number(row.sequence),
            replayed: true,
          };
    });

  if (attempt.status === 'published') {
    const existing = await readBack();
    if (existing !== undefined) {
      return existing;
    }
  }

  let prepared: PreparedPublication;
  try {
    prepared = await prepare(db, {
      attemptId: input.attemptId,
      userId: attempt.userId,
    });
  } catch (error) {
    if (!(error instanceof PublicationRefusal)) {
      throw error;
    }
    return (await readBack()) ?? { kind: 'refused', code: error.code };
  }

  // `financeTransaction` reads any error with a string `code` as a database denial, so the
  // refusal is kept here; it is still thrown through, to roll the body back.
  let refusal: PublicationRefusalCode | undefined;
  const result = await financeTransaction(db, async (tx, fin) => {
    const clearance = await publicationClearance(tx, fin, attempt.operationId);
    if (clearance.status !== 'cleared') {
      return { kind: 'blocked', reason: clearance.reason } as const;
    }
    try {
      const published = await publish(tx, {
        attemptId: input.attemptId,
        executorRef: input.executorRef,
        prepared,
      });
      return { kind: 'published', ...published } as const;
    } catch (error) {
      if (error instanceof PublicationRefusal) {
        refusal = error.code;
      }
      throw error;
    }
  });
  if (refusal !== undefined) {
    return { kind: 'refused', code: refusal };
  }
  if (result.status === 'committed') {
    return result.value;
  }
  if (result.status === 'commitUnknown') {
    return (await readBack()) ?? { kind: 'commit_unknown' };
  }
  return {
    kind: 'not_committed',
    reason: result.status === 'denied' ? result.reason : result.status,
  };
}
