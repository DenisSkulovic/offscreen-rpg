import type { Actor } from '@offscreen/document-collections';
import type { Db, Tx } from '@offscreen/db';
import {
  listStoriesQuerySchema,
  STORY_LIST_LIMITS,
  type MemberStoryPage,
} from '../schemas/stories.schema.js';
import { actorSchema } from '../story/operation.schema.js';
import { shownTitle } from '../story/story-title.rules.js';
import {
  decodeStoryCursor,
  encodeStoryCursor,
  type Position,
} from './list-cursor.rules.js';
import type { StoryListRepository } from './story-list.repository.js';

export type ListMemberStoriesResult =
  | ({ readonly kind: 'ok' } & MemberStoryPage)
  | { readonly kind: 'invalid-cursor' };

/**
 * The actor's readable stories, newest membership first, keyset on the member row's
 * `(created_at, story_id)`. One statement; the cursor is a position, never a grant.
 */
export class StoryListService {
  constructor(
    private readonly stories: Pick<StoryListRepository, 'listReadable'>,
  ) {}

  async listForMember(
    db: Db | Tx,
    actor: Actor,
    input: { cursor?: string | undefined; limit?: number | undefined },
  ): Promise<ListMemberStoriesResult> {
    const { userId } = actorSchema.parse(actor);
    const { cursor, limit } = listStoriesQuerySchema.parse(input);
    const size = limit ?? STORY_LIST_LIMITS.defaultPage;
    let after: Position | undefined;
    if (cursor !== undefined) {
      after = decodeStoryCursor(userId, cursor);
      if (after === undefined) {
        return { kind: 'invalid-cursor' };
      }
    }
    const rows = await this.stories.listReadable(db, userId, after, size + 1);
    return this.toPage(userId, rows, size);
  }

  private toPage(
    userId: string,
    rows: Awaited<ReturnType<StoryListRepository['listReadable']>>,
    size: number,
  ): ListMemberStoriesResult {
    const pageRows = rows.slice(0, size);
    const items = pageRows.map(({ storyId, title, canRead, canPlay }) => ({
      storyId,
      title: shownTitle(title),
      canRead,
      canPlay,
    }));
    const last = pageRows[pageRows.length - 1];
    return rows.length > size && last !== undefined
      ? { kind: 'ok', items, nextCursor: encodeStoryCursor(userId, last) }
      : { kind: 'ok', items };
  }
}
