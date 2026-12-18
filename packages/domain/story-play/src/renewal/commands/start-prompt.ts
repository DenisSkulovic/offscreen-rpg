import { randomUUID } from 'node:crypto';
import {
  createStoryInTransaction,
  lockStoryRoot,
  readCaptureForAdmission,
} from '@offscreen/stories';
import { UNTITLED_STORY_TITLE } from '@offscreen/stories/schemas';
import { defaultProfile, type ProfilePin } from '@offscreen/storyteller';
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
  currentEditions,
  earlierCreation,
  namedProfile,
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

type Earlier = Awaited<ReturnType<typeof earlierCreation>>;

/** A named revision, else the story's own on a repeat, else the current novelist (SP-11, SP-12). */
async function profileOf(
  tx: Tx,
  fallback: ProfilePin | undefined,
  source: Prompt,
  earlier: Earlier,
): Promise<ProfilePin | undefined> {
  if (source.profile !== undefined) {
    return await namedProfile(tx, source.profile);
  }
  if (earlier !== undefined && !earlier.removed) {
    return earlier.profile;
  }
  return fallback;
}

/** A repeat names the Libraries at the editions it first adopted, not their latest. */
async function referencesOf(tx: Tx, source: Prompt, earlier: Earlier) {
  const wanted = source.references ?? [];
  if (earlier !== undefined && !earlier.removed) {
    const kept = earlier.references.map((r) => r.collectionId);
    if (
      wanted.length === kept.length &&
      wanted.every((id) => kept.includes(id))
    ) {
      return earlier.references.map(({ collectionId, edition }) => ({
        collectionId,
        edition,
      }));
    }
  }
  return await currentEditions(tx, wanted);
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
  novelist: ProfilePin | undefined,
): Promise<Result<Started | (Started & { attemptId: string })>> {
  const { tx, actor } = funded;
  const earlier = await earlierCreation(tx, actor, input.clientKey);
  if (earlier?.removed) {
    return refuse('not_found');
  }
  const profilePin = await profileOf(tx, novelist, source, earlier);
  const references = await referencesOf(tx, source, earlier);
  if (profilePin === undefined) {
    return refuse('profile_unavailable');
  }
  if (references === undefined) {
    return refuse('not_found');
  }
  const created = await createStoryInTransaction(tx, actor, {
    operationId: input.clientKey,
    title: UNTITLED_STORY_TITLE,
    profile: profilePin,
    direction: source.prompt,
    references: references.map((r) => r.collectionId),
    creativeSettings: {
      overrides: {},
      invention: broad,
      inventionPreset: 'open-world',
      inventionCeiling: broad,
    },
  });
  if (created.kind !== 'created') {
    return valueRefusal(created.kind, false);
  }
  if (created.replayed) {
    return await replayOf(tx, input, created.storyId);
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
  // Read before the transaction takes a connection and Usage's lock, so a busy pool cannot starve it.
  const current = await defaultProfile(config.db);
  const novelist = current.status === 'available' ? current.pin : undefined;
  const outcome = await runFunded(config, (tx, fin) =>
    body({ tx, fin, config, actor }, input, source, novelist),
  );
  if ('attemptId' in outcome) {
    const { attemptId, ...started } = outcome;
    await afterCommit(config, started.storyId, attemptId);
    return started;
  }
  return outcome;
}
