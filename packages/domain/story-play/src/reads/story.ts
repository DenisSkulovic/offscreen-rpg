import { and, desc, eq, isNull } from 'drizzle-orm';
import { readProfileRevision } from '@offscreen/storyteller';
import { liveHeld } from '@offscreen/usage';
import { listMemberStories, readStoryTitle } from '@offscreen/stories';
import { requireAdmissible } from '../commands/admit.js';
import { stepStateOf } from '../commands/read-start.js';
import {
  Refused,
  refuse,
  type Actor,
  type Mode,
  type Refusal,
  type StoryPlayConfig,
  type Tx,
} from '../commands/shared.js';
import {
  latestAttempt,
  mayPlay,
  mayRead,
  openingStep,
  storyMode,
} from '../commands/story.js';
import { storyPassage, storyStep } from '../db/tables/progression.js';
import { pinnedCaptureSchema } from './stored.js';
import type { StepState } from '../schemas/shapes.js';
import { notFound, passageOf, type Page, type Passage } from './passages.js';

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
      | 'writer_busy'
      | { readonly code: 'daily_steps_used_up'; readonly until: string };
  } | null;
}

export type Blocked = NonNullable<NonNullable<StoryView['next']>['blocked']>;

/** The reason a step would be refused now, if any (SP-91, SP-200). */
export async function blockedReasonOf(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  next: { kind: 'opening' | 'continuation'; mode: Mode; maximum: string },
): Promise<Blocked | undefined> {
  try {
    await requireAdmissible(tx, config, actor, next);
    // Another live attempt, held or sealed and not yet ended, restricts every live step (USG-50, USG-59).
    return next.mode === 'live' && (await liveHeld(tx)).status === 'held'
      ? 'writer_busy'
      : undefined;
  } catch (error) {
    // Only a refusal is a reason; a defect or a failed dependency read fails the view (SP-91).
    if (!(error instanceof Refused)) {
      throw error;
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
  return (await stepStateOf(tx, config, { kind, mode }, attempt)) ?? null;
}

export async function readStory(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  storyId: string,
): Promise<StoryView | Refusal> {
  if (!(await mayRead(tx, actor, storyId))) {
    return notFound();
  }
  const title = await readStoryTitle(tx, storyId);
  if (title === undefined) {
    return notFound();
  }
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
    ? await blockedReasonOf(tx, config, actor, {
        kind: 'continuation',
        mode,
        maximum,
      })
    : undefined;
  return {
    storyId,
    title,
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
  /** The Storyteller profile that writes the story, where its opening step captured one (SP-97). */
  readonly profileName?: string;
  /** Present when the opening failed (SP-97). */
  readonly retry?: { readonly attemptId: string; readonly maximum: string };
}

/** SP-97: the actor's stories, with the opening's state. Paging and its cursor are Stories'. */
export async function listStories(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  cursor?: string,
): Promise<Page<StorySummary> | Refusal> {
  const page = await listMemberStories(tx, actor, { cursor });
  if (page.kind === 'invalid-cursor') {
    return refuse('invalid_input');
  }
  const items: StorySummary[] = [];
  for (const row of page.items) {
    items.push({
      storyId: row.storyId,
      title: row.title,
      ...(await openingState(tx, config, row.storyId)),
      ...(await profileNameOf(tx, row.storyId)),
    });
  }
  return page.nextCursor === undefined
    ? { items }
    : { items, next: page.nextCursor };
}

/** The captured profile's name; a prepared story has no opening step and so names none. */
async function profileNameOf(
  tx: Tx,
  storyId: string,
): Promise<{ profileName: string } | Record<string, never>> {
  const step = await openingStep(tx, storyId);
  if (step === undefined) {
    return {};
  }
  const { profileId, revisionId } = pinnedCaptureSchema.parse(
    step.capture,
  ).profile;
  const revision = await readProfileRevision(tx, { profileId, revisionId });
  return { profileName: revision.name };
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
      : await stepStateOf(
          tx,
          config,
          { kind: 'opening', mode: await storyMode(tx, storyId) },
          attempt,
        );
  return shown?.state === 'failed'
    ? { state: 'opening_failed', retry: shown.retry }
    : { state: 'being_started' };
}
