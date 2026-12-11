import { CorruptContentError } from '@offscreen/text-versioning';
import { sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { lockContentScopeShared } from '../../content/locks.js';
import { createFence, type FenceIdentity } from '../attempts/fence.js';
import { ContentErasedError } from '../../content/errors.js';
import { prepareContent, putContent } from '../../content/write.js';

/** One body of a step: an input (instructions, messages, tool schemas) or a result. */
export interface StepBody {
  readonly text: string;
  readonly mediaType: string;
}

export interface CapturedBody {
  readonly digest: string;
  /** The digest is already a tombstone; nothing was written for it. */
  readonly erased: boolean;
}

/** Encodes bodies for `insertBodies`; done outside any transaction. */
export function prepareBodies(bodies: readonly StepBody[]) {
  return Promise.all(
    bodies.map(async (body) => ({
      content: await prepareContent({ text: body.text }),
      mediaType: body.mediaType,
    })),
  );
}

/**
 * Inserts step bodies as `optional` content, in ascending digest order. The caller holds
 * the shared content scope lock. An erased digest never aborts the others: the caller's
 * liveness check or settlement records it. Results keep input order.
 */
export async function insertBodies(
  tx: Tx,
  storyId: string,
  prepared: Awaited<ReturnType<typeof prepareBodies>>,
): Promise<CapturedBody[]> {
  const erased = new Set<string>();
  const unique = new Map(prepared.map((p) => [p.content.digest, p]));
  for (const digest of [...unique.keys()].sort()) {
    const entry = unique.get(digest);
    if (entry === undefined) {
      throw new Error('prepared digest missing from unique map');
    }
    const { content, mediaType } = entry;
    try {
      await putContent(tx, storyId, content, mediaType, 'optional');
    } catch (error) {
      // Thrown before any write, so the transaction stays usable.
      if (!(error instanceof ContentErasedError)) {
        throw error;
      }
      erased.add(digest);
    }
  }
  return prepared.map(({ content }) => ({
    digest: content.digest,
    erased: erased.has(content.digest),
  }));
}

/**
 * Stores the inputs of a new step (DUR §7.1 step 0) in one short transaction, without the
 * finance lock: shared content scope lock, then the write fence, so nothing composed from
 * erased content is stored once an erasure is pending. Results are stored by
 * `storeResult`, which must work without the fence.
 */
export async function captureBodies(
  db: Db,
  identity: FenceIdentity,
  bodies: readonly StepBody[],
): Promise<CapturedBody[]> {
  const prepared = await prepareBodies(bodies);
  return db.transaction(async (tx) => {
    await lockContentScopeShared(tx, identity.storyId);
    await createFence(identity)(tx);
    return insertBodies(tx, identity.storyId, prepared);
  });
}

/**
 * Whether every input digest of a step is still live (DUR §7.1 step 1). The caller holds
 * the shared content scope lock. A digest with no row was never captured: corrupt.
 */
export async function inputsLive(
  tx: Tx,
  storyId: string,
  digests: readonly string[],
): Promise<boolean> {
  const wanted = [...new Set(digests)];
  const { rows } = await tx.execute<{ erased: boolean }>(sql`
    select erased_at is not null as erased from story_play_content
    where story_id = ${storyId} and digest = any(${sql.param(wanted)}::text[])`);
  if (rows.length !== wanted.length) {
    throw new CorruptContentError('content row is missing');
  }
  return rows.every((row) => !row.erased);
}
