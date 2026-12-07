import { CorruptContentError } from '@offscreen/text-versioning';
import { sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/document-collections';
import { lockContentScopeShared } from '../admission/command.js';
import {
  ContentErasedError,
  prepareContent,
  putContent,
} from '../content/content.js';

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

/**
 * Stores step bodies as `optional` content (DUR §7.1 steps 0 and 4): encoded outside any
 * transaction, then inserted in one short transaction under the shared content scope lock,
 * without the finance lock, in ascending digest order. An erased digest never aborts the
 * others: the caller's liveness check or settlement records it. Results keep input order.
 */
export async function captureBodies(
  db: Db,
  storyId: string,
  bodies: readonly StepBody[],
): Promise<CapturedBody[]> {
  const prepared = await Promise.all(
    bodies.map(async (body) => ({
      content: await prepareContent({ text: body.text }),
      mediaType: body.mediaType,
    })),
  );
  const erased = new Set<string>();
  await db.transaction(async (tx) => {
    await lockContentScopeShared(tx, storyId);
    const unique = new Map(prepared.map((p) => [p.content.digest, p]));
    for (const digest of [...unique.keys()].sort()) {
      const { content, mediaType } = unique.get(digest)!;
      try {
        await putContent(tx, storyId, content, mediaType, 'optional');
      } catch (error) {
        // Thrown before any write, so the transaction stays usable.
        if (!(error instanceof ContentErasedError)) throw error;
        erased.add(digest);
      }
    }
  });
  return prepared.map(({ content }) => ({
    digest: content.digest,
    erased: erased.has(content.digest),
  }));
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
  if (rows.length !== wanted.length)
    throw new CorruptContentError('content row is missing');
  return rows.every((row) => !row.erased);
}
