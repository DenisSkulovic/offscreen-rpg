import { and, asc, desc, eq, gt, isNull } from 'drizzle-orm';
import { story, storyMember } from '@offscreen/stories/db';
import { requireAdmissible } from '../commands/admit.js';
import { stepStateOf } from '../commands/read-start.js';
import {
  Refused,
  type Actor,
  type Mode,
  type Refusal,
  type StoryPlayConfig,
  type Tx,
} from '../commands/shared.js';
import {
  latestAttempt,
  mayPlay,
  openingStep,
  storyMode,
} from '../commands/story.js';
import { storyPassage, storyStep } from '../db/tables/progression.js';
import type { StepState } from '../schemas/shapes.js';
import {
  notFound,
  passageOf,
  readable,
  type Page,
  type Passage,
} from './passages.js';

export interface StoryView {
  readonly storyId: string;
  readonly title: string;
  readonly mode: Mode;
  readonly passage: Passage | null;
  readonly continuation: StepState | null;
  readonly next: {
    readonly maximum: string;
    readonly blocked?:
      | 'live_writing_unavailable'
      | { readonly code: 'daily_steps_used_up'; readonly until: string };
  } | null;
}

/** The reason the next step would be refused now, if any (SP-91). */
async function blockedReason(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  next: { mode: Mode; maximum: string },
): Promise<NonNullable<StoryView['next']>['blocked']> {
  try {
    await requireAdmissible(tx, config, actor, {
      kind: 'continuation',
      ...next,
    });
    return undefined;
  } catch (error) {
    // A dependency that cannot answer leaves the reason unknown; the view is still readable (SP-90, SP-91).
    if (!(error instanceof Refused)) {
      return undefined;
    }
    const { refusal } = error;
    if (refusal.refused === 'live_writing_unavailable') {
      return 'live_writing_unavailable';
    }
    return refusal.refused === 'daily_steps_used_up'
      ? { code: 'daily_steps_used_up', until: refusal.until }
      : undefined;
  }
}

/** The state of the story's unpublished step, if one exists. */
async function continuationOf(
  tx: Tx,
  config: StoryPlayConfig,
  storyId: string,
  mode: Mode,
): Promise<StepState | null> {
  const [pending] = await tx
    .select()
    .from(storyStep)
    .where(
      and(eq(storyStep.storyId, storyId), isNull(storyStep.publishedPassage)),
    )
    .orderBy(desc(storyStep.base))
    .limit(1);
  if (pending === undefined) {
    return null;
  }
  const attempt = await latestAttempt(tx, pending.id);
  if (attempt === undefined) {
    return null;
  }
  const kind = pending.kind === 'opening' ? 'opening' : 'continuation';
  return stepStateOf(config, { kind, mode }, attempt) ?? null;
}

export async function readStory(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  storyId: string,
): Promise<StoryView | Refusal> {
  if (!(await readable(tx, actor, storyId))) {
    return notFound();
  }
  const [root] = await tx
    .select({ title: story.title })
    .from(story)
    .where(eq(story.id, storyId));
  const mode = await storyMode(tx, storyId);
  const [latest] = await tx
    .select()
    .from(storyPassage)
    .where(eq(storyPassage.storyId, storyId))
    .orderBy(desc(storyPassage.number))
    .limit(1);
  const continuation = await continuationOf(tx, config, storyId, mode);
  const maximum = config.policy.continuation[mode].cap;
  const offersNext =
    latest !== undefined &&
    continuation === null &&
    (await mayPlay(tx, actor, storyId));
  const blocked = offersNext
    ? await blockedReason(tx, config, actor, { mode, maximum })
    : undefined;
  return {
    storyId,
    title: root?.title ?? '',
    mode,
    passage: latest === undefined ? null : await passageOf(tx, latest),
    continuation,
    next: offersNext
      ? { maximum, ...(blocked === undefined ? {} : { blocked }) }
      : null,
  };
}

export interface StorySummary {
  readonly storyId: string;
  readonly title: string;
  readonly state: 'being_started' | 'opening_failed' | 'playable';
  /** Present when the opening failed (SP-97). */
  readonly retry?: { readonly attemptId: string; readonly maximum: string };
}

const LIST_PAGE = 20;

/** SP-97: the actor's stories, with the opening's state. */
export async function listStories(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  cursor?: string,
): Promise<Page<StorySummary>> {
  const rows = await tx
    .select({ id: story.id, title: story.title })
    .from(storyMember)
    .innerJoin(story, eq(story.id, storyMember.storyId))
    .where(
      and(
        eq(storyMember.userId, actor.userId),
        eq(storyMember.canRead, true),
        cursor === undefined ? undefined : gt(story.id, cursor),
      ),
    )
    .orderBy(asc(story.id))
    .limit(LIST_PAGE + 1);
  const items: StorySummary[] = [];
  for (const row of rows.slice(0, LIST_PAGE)) {
    items.push({
      storyId: row.id,
      title: row.title,
      ...(await openingState(tx, config, row.id)),
    });
  }
  const last = items.at(-1);
  return rows.length > LIST_PAGE && last !== undefined
    ? { items, next: last.storyId }
    : { items };
}

/** A story with no opening step was prepared: its opening is published with it (SP-97). */
async function openingState(
  tx: Tx,
  config: StoryPlayConfig,
  storyId: string,
): Promise<Pick<StorySummary, 'state' | 'retry'>> {
  const step = await openingStep(tx, storyId);
  if (step === undefined) {
    return { state: 'playable' };
  }
  if (step.publishedPassage !== null) {
    return { state: 'playable' };
  }
  const attempt = await latestAttempt(tx, step.id);
  const shown =
    attempt === undefined
      ? undefined
      : stepStateOf(
          config,
          { kind: 'opening', mode: await storyMode(tx, storyId) },
          attempt,
        );
  return shown?.state === 'failed'
    ? { state: 'opening_failed', retry: shown.retry }
    : { state: 'being_started' };
}
