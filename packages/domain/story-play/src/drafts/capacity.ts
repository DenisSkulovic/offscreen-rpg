import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';

/** Active retained drafts of one story: at most 32 and 8 MiB (CHANGE item 2, step 5). */
export const MAX_ACTIVE_DRAFTS = 32;
export const MAX_ACTIVE_DRAFT_BYTES = 8 * 1024 * 1024;

export interface ActiveDraft {
  readonly id: string;
  readonly byteLength: number;
}

export type CapacityViolation = 'draft-count' | 'draft-bytes';

/** The story's active drafts (`released_at_sequence IS NULL`) with their body sizes. */
export async function loadActiveDrafts(
  tx: Tx,
  storyId: string,
): Promise<ActiveDraft[]> {
  const { rows } = await tx.execute<{
    id: string;
    byte_length: string | number;
  }>(sql`
    select d.id, c.byte_length
    from story_retained_draft d
    join story_play_content c on c.story_id = d.story_id and c.digest = d.content_digest
    where d.story_id = ${storyId} and d.released_at_sequence is null
    order by d.id`);
  return rows.map((r) => ({ id: r.id, byteLength: Number(r.byte_length) }));
}

/** Pure: the active set after releasing `release` and retaining bodies of `retainBytes`. */
export function checkDraftCapacity(input: {
  readonly active: readonly ActiveDraft[];
  readonly release: readonly string[];
  readonly retainBytes: readonly number[];
}): CapacityViolation | undefined {
  const released = new Set(input.release);
  const kept = input.active.filter((d) => !released.has(d.id));
  if (kept.length + input.retainBytes.length > MAX_ACTIVE_DRAFTS)
    return 'draft-count';
  const bytes =
    kept.reduce((sum, d) => sum + d.byteLength, 0) +
    input.retainBytes.reduce((sum, b) => sum + b, 0);
  return bytes > MAX_ACTIVE_DRAFT_BYTES ? 'draft-bytes' : undefined;
}
