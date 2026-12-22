import { eq } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import { refuse } from '../refusal.mapper.js';
import type { Actor, Result } from '../story-play.types.js';
import type { StoryPlayConfig } from '../story-play-config.types.js';
import { storyAttempt, storyStep } from '../db/tables/progression.js';
import { discloser } from './disclose.js';
import { readPublishedChanges, type PublishedChanges } from './changes.js';
import type { ChangeHub } from './change-hub.js';
import type { PreviewBatch, PreviewHub } from './preview-hub.js';
import { readSteps, type InspectionStep } from './steps.js';

export interface InspectionConfig {
  readonly db: Db;
  /** Where Usage is reached: the real one unless a unit test gives its fake (USG-72). */
  readonly usage?: StoryPlayConfig['usage'];
  readonly deployment: 'development' | 'release';
  /** The developers (user ids) who may inspect. */
  readonly allowlist: readonly string[];
  /** Where attempts report previews. */
  readonly previews: PreviewHub;
  /** Where committed-change hints arrive; the development event stream follows them. */
  readonly changes: ChangeHub;
}

/** What the development event stream carries (SP-148); the first event confirms the inspected story. */
export type InspectionEvent =
  | {
      readonly type: 'ready';
      readonly storyId: string;
      readonly developerId: string;
    }
  | { readonly type: 'changed' };

export interface Inspection {
  listSteps(
    developer: Actor,
    storyId: string,
  ): Promise<Result<readonly InspectionStep[]>>;
  preview(
    developer: Actor,
    attemptId: string,
    signal: AbortSignal,
  ): Promise<Result<AsyncIterable<PreviewBatch>>>;
  /** The documents one passage's publication changed, a page at a time (SP-147). */
  listChanges(
    developer: Actor,
    storyId: string,
    passage: number,
    cursor?: string,
  ): Promise<Result<PublishedChanges>>;
  /** A stream of `ready`, then `changed` after every commit of the story (SP-148). */
  events(
    developer: Actor,
    storyId: string,
    signal: AbortSignal,
  ): Promise<Result<AsyncIterable<InspectionEvent>>>;
}

const DENIED = refuse('not_found');

async function storyOfAttempt(
  db: Db,
  attemptId: string,
): Promise<string | undefined> {
  try {
    const [row] = await db
      .select({ storyId: storyStep.storyId })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(eq(storyAttempt.id, attemptId));
    return row?.storyId;
  } catch {
    return undefined;
  }
}

/** `ready`, then `changed` after each hint; every hint is permitted again first (SP-148). */
async function* followStory(
  config: InspectionConfig,
  who: { developer: Actor; storyId: string },
  signal: AbortSignal,
  permit: () => Promise<boolean>,
): AsyncGenerator<InspectionEvent> {
  const { developer, storyId } = who;
  yield { type: 'ready', storyId, developerId: developer.userId };
  for await (const _ of config.changes.subscribe(storyId, signal)) {
    if (!(await permit())) {
      return;
    }
    yield { type: 'changed' };
  }
}

/**
 * Development inspection (SP-140 to SP-143). It only reads, and only in development. Every read
 * and every stream batch checks the allowlist, the story's opt-in and current read access, and
 * is audited before anything is returned; any denial or audit failure is the same `not_found`.
 */
export function createInspection(config: InspectionConfig): Inspection | null {
  if (config.deployment !== 'development') {
    return null;
  }
  const { db } = config;
  const disclose = discloser(config);

  return {
    async listSteps(developer, storyId) {
      if (!(await disclose(developer, storyId, 'steps'))) {
        return DENIED;
      }
      return await readSteps(config, storyId);
    },
    async listChanges(developer, storyId, passage, cursor) {
      if (!(await disclose(developer, storyId, `changes:${String(passage)}`))) {
        return DENIED;
      }
      try {
        const changes = await db.transaction((tx) =>
          readPublishedChanges(tx, {
            storyId,
            passage,
            ...(cursor === undefined ? {} : { cursor }),
          }),
        );
        return changes ?? DENIED;
      } catch {
        return DENIED;
      }
    },
    async events(developer, storyId, signal) {
      if (!(await disclose(developer, storyId, 'events'))) {
        return DENIED;
      }
      const permit = () => disclose(developer, storyId, 'events');
      return followStory(config, { developer, storyId }, signal, permit);
    },
    async preview(developer, attemptId, signal) {
      const storyId = await storyOfAttempt(db, attemptId);
      if (
        storyId === undefined ||
        !(await disclose(developer, storyId, `preview:${attemptId}`))
      ) {
        return DENIED;
      }
      const permit = () => disclose(developer, storyId, `preview:${attemptId}`);
      return config.previews.subscribe(attemptId, signal, permit);
    },
  };
}
