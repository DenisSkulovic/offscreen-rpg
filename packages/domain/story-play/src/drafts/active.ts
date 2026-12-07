import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';
import { storyRetainedDraft } from '../db/tables.js';

export interface ActiveDraft {
  readonly id: string;
  /** Relative to the `/drafts` mount. */
  readonly path: string;
  readonly digest: string;
  readonly createdAtSequence: number;
}

const compareC = (a: string, b: string): number =>
  Buffer.compare(Buffer.from(a), Buffer.from(b));

/** The story's unreleased drafts, ordered by path then id. */
export async function loadActiveDrafts(
  tx: Tx,
  storyId: string,
): Promise<ActiveDraft[]> {
  const rows = await tx
    .select({
      id: storyRetainedDraft.id,
      path: storyRetainedDraft.path,
      digest: storyRetainedDraft.contentDigest,
      createdAtSequence: storyRetainedDraft.createdAtSequence,
    })
    .from(storyRetainedDraft)
    .where(
      and(
        eq(storyRetainedDraft.storyId, storyId),
        isNull(storyRetainedDraft.releasedAtSequence),
      ),
    );
  return rows
    .sort((a, b) => compareC(a.path, b.path) || compareC(a.id, b.id))
    .map((r) => ({ ...r, path: r.path.replace(/^\/+/, '') }));
}
