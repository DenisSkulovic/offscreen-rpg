import type { Actor } from '@offscreen/document-collections';
import type { Db, Tx } from '@offscreen/db';
import { STORY_LIST_LIMITS } from '../schemas/stories.types.js';
import {
  decodeStoryCursor,
  encodeStoryCursor,
  type Position,
} from './list-cursor.rules.js';
import { actorSchema, listStoriesSchema } from './operation.schema.js';
import { shownTitle } from './story-title.rules.js';
import type { StoryRepository } from './story.repository.js';

/** The Stories-owned part of a story summary. */
interface MemberStory {
  storyId: string;
  title: string;
  canAdmin: boolean;
  canRead: boolean;
  canPlay: boolean;
}

export type ListMemberStoriesResult =
  | {
      readonly kind: 'ok';
      items: MemberStory[];
      nextCursor?: string;
    }
  | { readonly kind: 'invalid-cursor' };

/** What is read of stories, and how others serialize on one. Decides no authority. */
export class StoryReadingService {
  constructor(
    private readonly stories: Pick<
      StoryRepository,
      'lock' | 'find' | 'listReadable'
    >,
  ) {}

  /**
   * The story root `FOR NO KEY UPDATE` for a Story Play root holder (admission,
   * publication). It conflicts with every other root holder, but not with the
   * `FOR KEY SHARE` that foreign-key inserts into rows referencing the story take.
   * Absent when the story does not exist.
   */
  async lockRoot(tx: Tx, storyId: string) {
    const row = await this.stories.lock(tx, storyId, 'no key update');
    return row
      ? {
          libraryId: row.libraryId,
          currentConfigurationRevision: row.currentConfigurationRevision,
        }
      : undefined;
  }

  /** STY-6: the story's title, or `undefined` when no such story exists. */
  async readTitle(tx: Db | Tx, storyId: string): Promise<string | undefined> {
    const row = await this.stories.find(tx, storyId);
    return row && shownTitle(row.title);
  }

  /** STY-7: the id of the story's Library, or `undefined` when no such story exists. Takes no lock. */
  async readLibraryId(
    tx: Db | Tx,
    storyId: string,
  ): Promise<string | undefined> {
    return (await this.stories.find(tx, storyId))?.libraryId;
  }

  /** STY-7: the story's current configuration revision, or `undefined` when no such story exists. Takes no lock. */
  async readConfigurationRevision(
    tx: Db | Tx,
    storyId: string,
  ): Promise<number | undefined> {
    const row = await this.stories.find(tx, storyId);
    return row?.currentConfigurationRevision;
  }

  /**
   * The actor's readable stories, newest membership first, keyset on the member row's
   * `(created_at, story_id)`. One statement; the cursor is a position, never a grant.
   */
  async listForMember(
    db: Db | Tx,
    actor: Actor,
    input: { cursor?: string | undefined; limit?: number | undefined },
  ): Promise<ListMemberStoriesResult> {
    const { userId } = actorSchema.parse(actor);
    const { cursor, limit } = listStoriesSchema.parse(input);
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
    rows: Awaited<ReturnType<StoryRepository['listReadable']>>,
    size: number,
  ): ListMemberStoriesResult {
    const pageRows = rows.slice(0, size);
    const items = pageRows.map(
      ({ storyId, title, canAdmin, canRead, canPlay }) => ({
        storyId,
        title: shownTitle(title),
        canAdmin,
        canRead,
        canPlay,
      }),
    );
    const last = pageRows[pageRows.length - 1];
    return rows.length > size && last !== undefined
      ? { kind: 'ok', items, nextCursor: encodeStoryCursor(userId, last) }
      : { kind: 'ok', items };
  }
}
