import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { referenceContent } from '../../content/write.js';
import { storyRetainedDraft } from '../../db/tables/index.js';

export interface RetainedDraftInput {
  readonly path: string;
  readonly digest: string;
}

/** A draft belongs to publication `sequence` when created <= sequence < released (NULL = still active). */
export function draftBelongsTo(
  draft: { createdAtSequence: number; releasedAtSequence: number | null },
  sequence: number,
): boolean {
  return (
    draft.createdAtSequence <= sequence &&
    (draft.releasedAtSequence === null || sequence < draft.releasedAtSequence)
  );
}

/** Distinct digests in ascending code-unit order: the one lock order of every content writer. */
export const ascendingDigests = (digests: readonly string[]): string[] =>
  [...new Set(digests)].sort((a, b) => {
    if (a === b) {
      return 0;
    }
    return a < b ? -1 : 1;
  });

/** Raised when a release names a draft that is not an active draft of the story. */
export class UnknownDraftError extends Error {
  constructor() {
    super('unknown-draft');
    this.name = 'UnknownDraftError';
  }
}

/**
 * Publication step 8. The caller holds the shared content scope lock. The retained bodies
 * already exist in `story_play_content` (sealed). All affected content rows are locked in
 * one statement in ascending digest order, then each is referenced authoritatively
 * (upgrade-only, re-encoded full if it deltas on an optional base). Then the draft rows are
 * created at `sequence` and the released ones get `released_at_sequence = sequence`.
 */
export async function settleDrafts(
  tx: Tx,
  input: {
    readonly storyId: string;
    readonly sequence: number;
    readonly retain: readonly RetainedDraftInput[];
    readonly release: readonly string[];
  },
): Promise<void> {
  const digests = ascendingDigests(input.retain.map((r) => r.digest));
  if (digests.length > 0) {
    await tx.execute(sql`
      select digest from story_play_content
      where story_id = ${input.storyId} and digest = any(${sql.param(digests)}::text[])
      order by digest for no key update`);
    for (const digest of digests) {
      await referenceContent(tx, input.storyId, digest);
    }
  }
  if (input.release.length > 0) {
    const { rows } = await tx.execute<{ id: string }>(sql`
      update story_retained_draft set released_at_sequence = ${input.sequence}
      where story_id = ${input.storyId} and released_at_sequence is null
        and id = any(${sql.param([...input.release])}::uuid[])
      returning id`);
    if (rows.length !== new Set(input.release).size) {
      throw new UnknownDraftError();
    }
  }
  if (input.retain.length > 0) {
    await tx.insert(storyRetainedDraft).values(
      input.retain.map((r) => ({
        id: randomUUID(),
        storyId: input.storyId,
        path: r.path,
        contentDigest: r.digest,
        createdAtSequence: input.sequence,
      })),
    );
  }
}
