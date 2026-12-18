import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { readCaptureForAdmission } from '@offscreen/stories';
import { storyChoice, storyStep } from '../db/tables/progression.js';
import { chooseInputSchema } from '../schemas/shapes.js';
import {
  admitAttempt,
  requireAdmissible,
  requireModeOffered,
} from './admit.js';
import { afterCommit, runFunded } from './run.js';
import { latestPassage, lockAndAuthorize, storyMode } from './story.js';
import {
  Refused,
  captureOf,
  refuse,
  type Actor,
  type Result,
  type StoryPlayConfig,
} from './shared.js';

export interface Chosen {
  readonly stepId: string;
  readonly replayed: boolean;
}

/** The step of a continuation is its own record; the mode is the story's fixed mode. */
export async function choose(
  config: StoryPlayConfig,
  actor: Actor,
  raw: unknown,
): Promise<Result<Chosen>> {
  const parsed = chooseInputSchema.safeParse(raw);
  if (!parsed.success) {
    return refuse('invalid_input');
  }
  const input = parsed.data;
  const outcome = await runFunded(config, async (tx, fin) => {
    const { storyId } = input;
    await lockAndAuthorize(tx, actor, storyId);
    const [made] = await tx
      .select()
      .from(storyChoice)
      .where(
        and(
          eq(storyChoice.storyId, storyId),
          eq(storyChoice.passage, input.passage),
        ),
      );
    if (made?.option === input.option) {
      return { stepId: made.stepId, replayed: true };
    }
    const current = await latestPassage(tx, storyId);
    if (current?.number !== input.passage) {
      throw new Refused(refuse('out_of_date'));
    }
    const offered = Array.isArray(current.options) ? current.options.length : 0;
    if (input.option >= offered) {
      throw new Refused(refuse('not_offered'));
    }
    if (made !== undefined) {
      throw new Refused(refuse('already_chosen'));
    }
    const mode = await storyMode(tx, config, storyId);
    requireModeOffered(config, mode);
    const cap = await requireAdmissible(tx, config, actor, {
      kind: 'continuation',
      mode,
      maximum: input.maximum,
    });
    const capture = await readCaptureForAdmission(tx, storyId);
    const stepId = randomUUID();
    await tx.insert(storyStep).values({
      id: stepId,
      storyId,
      base: input.passage,
      kind: 'continuation',
      mode,
      configurationRevision: capture.configurationRevision,
      capture: captureOf(capture),
    });
    await tx.insert(storyChoice).values({
      storyId,
      passage: input.passage,
      option: input.option,
      actorId: actor.userId,
      stepId,
    });
    const attemptId = await admitAttempt(tx, fin, config, actor, {
      stepId,
      storyId,
      number: 1,
      kind: 'continuation',
      mode,
      cap,
    });
    return { stepId, replayed: false, attemptId };
  });
  if ('attemptId' in outcome) {
    await afterCommit(config, input.storyId, outcome.attemptId);
    return { stepId: outcome.stepId, replayed: false };
  }
  return outcome;
}
