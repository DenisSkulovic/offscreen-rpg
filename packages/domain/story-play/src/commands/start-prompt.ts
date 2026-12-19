import { randomUUID } from 'node:crypto';
import {
  createStoryInTransaction,
  lockStoryRoot,
  readCaptureForAdmission,
} from '@offscreen/stories';
import { UNTITLED_STORY_TITLE } from '@offscreen/stories/schemas';
import { readRevisionPin, type ProfilePin } from '@offscreen/storyteller';
import { storySetting, storyStep } from '../db/tables/progression.js';
import type { StartInput } from '../schemas/shapes.js';
import {
  admitAttempt,
  requireAdmissible,
  requireModeOffered,
  type Funded,
} from './admit.js';
import { afterCommit, runFunded } from './run.js';
import {
  replayOf,
  valueRefusal,
  type Prompt,
  type Started,
} from './start-shared.js';
import {
  Refused,
  captureOf,
  refuse,
  type Actor,
  type Result,
  type StoryPlayConfig,
  type Tx,
} from './shared.js';

const broad = {
  characters: 'broad',
  places: 'broad',
  groups: 'broad',
  worldElements: 'broad',
  history: 'broad',
} as const;

/** The profile as the caller chose it: a named revision's pin, or `default` for Stories to resolve (SP-11, SP-12). */
async function profileOf(
  tx: Tx,
  source: Prompt,
): Promise<ProfilePin | 'default' | undefined> {
  return source.profile === undefined
    ? 'default'
    : await readRevisionPin(tx, {
        profileId: source.profile.id,
        revision: source.profile.revision,
      });
}

/** Steps 3 to 6 once the story is new: every refusal here is thrown and rolls the story back. */
async function admitOpening(
  funded: Funded,
  input: StartInput,
  storyId: string,
): Promise<{ stepId: string; attemptId: string }> {
  const { tx, config, actor } = funded;
  requireModeOffered(config, input.mode);
  if (input.inspect === true && config.deployment !== 'development') {
    throw new Refused(refuse('inspection_unavailable'));
  }
  const cap = await requireAdmissible(tx, config, actor, {
    kind: 'opening',
    mode: input.mode,
    maximum: input.maximum,
  });
  await lockStoryRoot(tx, storyId);
  const capture = await readCaptureForAdmission(tx, storyId, 1);
  await tx.insert(storySetting).values({
    storyId,
    mode: input.mode,
    inspect: input.inspect === true,
  });
  const stepId = randomUUID();
  await tx.insert(storyStep).values({
    id: stepId,
    storyId,
    base: 0,
    kind: 'opening',
    configurationRevision: capture.configurationRevision,
    capture: captureOf(capture),
  });
  const attemptId = await admitAttempt(funded, {
    stepId,
    storyId,
    number: 1,
    kind: 'opening',
    mode: input.mode,
    cap,
  });
  return { stepId, attemptId };
}

async function body(
  funded: Funded,
  input: StartInput,
  source: Prompt,
): Promise<Result<Started | (Started & { attemptId: string })>> {
  const { tx, actor } = funded;
  const profile = await profileOf(tx, source);
  if (profile === undefined) {
    return refuse('profile_unavailable');
  }
  const created = await createStoryInTransaction(tx, actor, {
    operationId: input.clientKey,
    title: UNTITLED_STORY_TITLE,
    profile,
    direction: source.prompt,
    references: source.references ?? [],
    creativeSettings:
      source.customization === undefined
        ? {
            overrides: {},
            invention: broad,
            inventionPreset: 'open-world',
            inventionCeiling: broad,
          }
        : { ...source.customization, inventionCeiling: broad },
  });
  if (created.kind !== 'created') {
    return valueRefusal(created.kind, false);
  }
  if (created.replayed) {
    return await replayOf(tx, input, actor, created.storyId);
  }
  const opened = await admitOpening(funded, input, created.storyId);
  return { storyId: created.storyId, replayed: false, ...opened };
}

/** SP-15: the story and its opening step are admitted in one finance transaction. */
export async function promptStart(
  config: StoryPlayConfig,
  actor: Actor,
  input: StartInput,
  source: Prompt,
): Promise<Result<Started>> {
  const outcome = await runFunded(config, (tx, fin) =>
    body({ tx, fin, config, actor }, input, source),
  );
  if ('attemptId' in outcome) {
    const { attemptId, ...started } = outcome;
    await afterCommit(config, started.storyId, attemptId);
    return started;
  }
  return outcome;
}
