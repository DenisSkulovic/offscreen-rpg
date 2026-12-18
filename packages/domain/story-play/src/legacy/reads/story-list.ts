import { and, eq, inArray } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import { listMemberStories } from '@offscreen/stories';
import { story, storyConfiguration } from '@offscreen/stories/db';
import { readProfileRevision } from '@offscreen/storyteller';
import type { Db, Tx } from '@offscreen/db';
import {
  hasFirstPassage,
  playerPhaseOf,
  readStoryStates,
} from '../progress/player-phase.js';
import type { StoryPage, StorySummary } from '../schemas/stories.js';

type MemberStory = Extract<
  Awaited<ReturnType<typeof listMemberStories>>,
  { kind: 'ok' }
>['items'][number];

/** The names of the profile revisions pinned by each story's current configuration. */
async function profileNames(
  tx: Tx,
  storyIds: string[],
): Promise<Map<string, string>> {
  if (storyIds.length === 0) {
    return new Map();
  }
  const pins = await tx
    .select({
      storyId: story.id,
      profileId: storyConfiguration.profileId,
      revisionId: storyConfiguration.profileRevisionId,
    })
    .from(story)
    .innerJoin(
      storyConfiguration,
      and(
        eq(storyConfiguration.storyId, story.id),
        eq(storyConfiguration.revision, story.currentConfigurationRevision),
      ),
    )
    .where(inArray(story.id, storyIds));
  const byRevision = new Map<string, string>();
  const names = new Map<string, string>();
  for (const { storyId, profileId, revisionId } of pins) {
    const name =
      byRevision.get(revisionId) ??
      (await readProfileRevision(tx, { profileId, revisionId })).name;
    byRevision.set(revisionId, name);
    names.set(storyId, name);
  }
  return names;
}

/** Adds the Story Play and profile facts to member rows, in the caller's snapshot. */
export async function summarizeStories(
  tx: Tx,
  members: readonly MemberStory[],
): Promise<StorySummary[]> {
  const ids = members.map(({ storyId }) => storyId);
  const states = await readStoryStates(tx, ids);
  const names = await profileNames(tx, ids);
  return members.map(({ storyId, title, canRead, canPlay }) => {
    const state = states.get(storyId);
    return {
      storyId,
      title,
      profileName: names.get(storyId) ?? null,
      phase: playerPhaseOf(state),
      firstPublished: hasFirstPassage(state),
      canRead,
      canPlay,
    };
  });
}

export type ListStoriesResult =
  ({ readonly kind: 'ok' } & StoryPage) | { readonly kind: 'invalid-cursor' };

/** `GET /stories`: the member list and its summaries from one snapshot. */
export async function listStories(
  db: Db,
  actor: Actor,
  input: { cursor?: string | undefined; limit?: number | undefined },
): Promise<ListStoriesResult> {
  return db.transaction(
    async (tx) => {
      const page = await listMemberStories(tx, actor, input);
      if (page.kind !== 'ok') {
        return page;
      }
      const items = await summarizeStories(tx, page.items);
      return page.nextCursor === undefined
        ? { kind: 'ok', items }
        : { kind: 'ok', items, nextCursor: page.nextCursor };
    },
    { isolationLevel: 'repeatable read' },
  );
}
