import { and, eq, notExists } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import { listMemberStories } from '@offscreen/stories';
import { story, storyMember } from '@offscreen/stories/db';
import { UNTITLED_STORY_TITLE } from '@offscreen/stories/schemas';
import type { Db, Tx } from '@offscreen/db';
import { storyPlayCommand, storyPublication } from '../db/tables/index.js';
import { playerPhaseOf, readStoryStates } from '../progress/player-phase.js';
import {
  HOME_LAUNCHES_MAX,
  type HomeLaunch,
  type HomeView,
} from '../schemas/stories.js';
import { summarizeStories } from './story-list.js';

/** This actor's launches of readable stories that have no passage yet. */
async function unfinishedLaunches(
  tx: Tx,
  userId: string,
): Promise<{ launches: HomeLaunch[]; moreLaunches: boolean }> {
  const rows = await tx
    .select({
      launchId: storyPlayCommand.commandKey,
      storyId: storyPlayCommand.storyId,
      title: story.title,
    })
    .from(storyPlayCommand)
    .innerJoin(story, eq(story.id, storyPlayCommand.storyId))
    .innerJoin(
      storyMember,
      and(
        eq(storyMember.storyId, storyPlayCommand.storyId),
        eq(storyMember.userId, userId),
        eq(storyMember.canRead, true),
      ),
    )
    .where(
      and(
        eq(storyPlayCommand.actorUserId, userId),
        eq(storyPlayCommand.kind, 'launch'),
        notExists(
          tx
            .select({ id: storyPublication.id })
            .from(storyPublication)
            .where(
              and(
                eq(storyPublication.storyId, storyPlayCommand.storyId),
                eq(storyPublication.kind, 'passage'),
              ),
            ),
        ),
      ),
    )
    // A stable order only; Home ranks nothing by recency.
    .orderBy(storyPlayCommand.commandKey)
    .limit(HOME_LAUNCHES_MAX + 1);
  const shown = rows.slice(0, HOME_LAUNCHES_MAX);
  const states = await readStoryStates(
    tx,
    shown.map(({ storyId }) => storyId),
  );
  return {
    launches: shown.map(({ launchId, storyId, title }) => ({
      launchId,
      storyId,
      title: title.trim() === '' ? UNTITLED_STORY_TITLE : title,
      phase: playerPhaseOf(states.get(storyId)),
    })),
    moreLaunches: rows.length > HOME_LAUNCHES_MAX,
  };
}

/**
 * `GET /stories/home`, from one snapshot. Any failed read throws: an empty view is only ever a
 * verified empty one.
 */
export async function readHome(db: Db, actor: Actor): Promise<HomeView> {
  return db.transaction(
    async (tx): Promise<HomeView> => {
      // Two rows tell zero, one and several apart.
      const page = await listMemberStories(tx, actor, { limit: 2 });
      if (page.kind !== 'ok') {
        throw new Error('a cursorless list refused');
      }
      const launches = await unfinishedLaunches(tx, actor.userId);
      if (page.items.length === 0) {
        return { view: 'begin', ...launches };
      }
      if (page.items.length > 1) {
        return { view: 'my-stories', ...launches };
      }
      const summaries = await summarizeStories(tx, page.items);
      const only = summaries[0];
      if (only === undefined) {
        throw new Error('one member row without summary');
      }
      return { view: 'continue', story: only, ...launches };
    },
    { isolationLevel: 'repeatable read' },
  );
}
