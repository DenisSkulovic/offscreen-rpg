import { and, desc, eq, isNull } from 'drizzle-orm';
import { createProfilePinServices } from '@offscreen/storyteller';
import { createStoryTransactionServices } from '@offscreen/stories';
import { stepStateOf } from '../commands/read-start.js';
import type { Actor, Mode, Refusal } from '../story-play.types.js';
import type { StoryPlayConfig } from '../story-play-config.types.js';
import type { Tx } from '@offscreen/db';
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

const { stories, listing } = createStoryTransactionServices();

const storyteller = createProfilePinServices();

export interface StoryView {
  readonly storyId: string;
  readonly title: string;
  readonly mode: Mode;
  readonly passage: Passage | null;
  readonly continuation: StepState | null;
  readonly next: { readonly maximum: string } | null;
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
  const title = await stories.readTitle(tx, storyId);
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
  return {
    storyId,
    title,
    mode,
    passage:
      latest === undefined ? null : await passageOf(tx, config, actor, latest),
    continuation,
    next: offersNext ? { maximum } : null,
  };
}

export interface StorySummary {
  readonly storyId: string;
  readonly title: string;
  readonly state: 'being_started' | 'opening_failed' | 'playable';
  /** The Storyteller profile that writes the story (SP-97). */
  readonly profileName: string;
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
  const page = await listing.listForMember(tx, actor, { cursor });
  if (page.kind === 'invalid-cursor') {
    return { refused: 'invalid_input' };
  }
  const items: StorySummary[] = [];
  for (const row of page.items) {
    const step = await openingStep(tx, row.storyId);
    if (step === undefined) {
      throw new Error('story has no opening step');
    }
    items.push({
      storyId: row.storyId,
      title: row.title,
      ...(await openingState(tx, config, row.storyId, step)),
      profileName: await profileNameOf(tx, step),
    });
  }
  return page.nextCursor === undefined
    ? { items }
    : { items, next: page.nextCursor };
}

/** The name of the profile the opening step captured. */
async function profileNameOf(
  tx: Tx,
  step: NonNullable<Awaited<ReturnType<typeof openingStep>>>,
): Promise<string> {
  const { profileId, revisionId } = pinnedCaptureSchema.parse(
    step.capture,
  ).profile;
  const revision = await storyteller.capturedRevisions.readRevision(tx, {
    profileId,
    revisionId,
  });
  return revision.name;
}

/** The opening step's state (SP-97). */
async function openingState(
  tx: Tx,
  config: StoryPlayConfig,
  storyId: string,
  step: NonNullable<Awaited<ReturnType<typeof openingStep>>>,
): Promise<Pick<StorySummary, 'state' | 'retry'>> {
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
