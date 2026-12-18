import type { PreparedNarrativeStart } from '@offscreen/content-packages';
import {
  createStoryInTransaction,
  lockStoryRoot,
  readCaptureForAdmission,
  readCreation,
  type CreationOrigin,
} from '@offscreen/stories';
import { resolveBuiltinRelease, type ProfilePin } from '@offscreen/storyteller';
import { z } from 'zod';
import { publishPrepared } from '../publication/publish-prepared.js';
import { storySetting } from '../db/tables/progression.js';
import type { Customization, StartInput } from '../schemas/shapes.js';
import { requireModeOffered } from './admit.js';
import { afterCommit, runPlain } from './run.js';
import {
  replayOf,
  valueRefusal,
  type Prepared,
  type Started,
} from './start-shared.js';
import {
  Refused,
  refuse,
  type Actor,
  type Result,
  type StoryPlayConfig,
  type Tx,
} from './shared.js';

const pinSchema = z.strictObject({
  key: z.string(),
  version: z.int(),
  digest: z.string(),
});

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function originOf(
  experience: PreparedNarrativeStart,
  source: Prepared,
): CreationOrigin {
  return {
    kind: 'prepared',
    customized: source.customization !== undefined,
    pin: {
      key: experience.key,
      version: experience.version,
      digest: experience.digest,
    },
    inventionCeiling: experience.inventionMaximum,
    releaseInvention: experience.recommendedInvention,
    locks: [...experience.locks].sort(),
  };
}

/** Without a customization the story takes the experience's own recommended settings. */
function settingsOf(
  source: Prepared,
  experience: PreparedNarrativeStart,
): Customization {
  return (
    source.customization ?? {
      overrides: {},
      invention: experience.recommendedInvention,
      inventionPreset: experience.inventionPreset,
    }
  );
}

interface Created {
  readonly input: StartInput;
  readonly experience: PreparedNarrativeStart;
  readonly profilePin: ProfilePin;
  readonly source: Prepared;
}

/** Steps 1, 3 and 7 of a prepared start; it opens no Usage operation. */
async function create(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  made: Created,
): Promise<Result<Started>> {
  const { input, experience, profilePin, source } = made;
  const created = await createStoryInTransaction(
    tx,
    actor,
    {
      operationId: input.clientKey,
      title: experience.title,
      profile: profilePin,
      direction: experience.start.text,
      references: [],
      creativeSettings: settingsOf(source, experience),
    },
    originOf(experience, source),
  );
  if (created.kind !== 'created') {
    return valueRefusal(created.kind, true);
  }
  if (created.replayed) {
    return await replayOf(tx, input, actor, created.storyId);
  }
  await lockStoryRoot(tx, created.storyId);
  requireModeOffered(config, input.mode);
  if (input.inspect === true && config.deployment !== 'development') {
    throw new Refused(refuse('inspection_unavailable'));
  }
  await tx.insert(storySetting).values({
    storyId: created.storyId,
    mode: input.mode,
    inspect: input.inspect === true,
  });
  await publishPrepared(tx, {
    storyId: created.storyId,
    actorId: actor.userId,
    experience,
    capture: await readCaptureForAdmission(tx, created.storyId, 1),
    publishedAt: config.clock(),
  });
  return { storyId: created.storyId, stepId: null, replayed: false };
}

interface Request {
  readonly config: StoryPlayConfig;
  readonly actor: Actor;
  readonly input: StartInput;
  readonly source: Prepared;
  readonly pin: z.infer<typeof pinSchema>;
}

async function body(tx: Tx, request: Request): Promise<Result<Started>> {
  const { config, actor, input, source, pin } = request;
  // SP-22: the earlier start answers before the experience is resolved, so a revised one still replays.
  const earlier = await readCreation(tx, actor, input.clientKey, {
    kind: 'prepared',
    pin,
    creativeSettings: source.customization,
  });
  if (earlier.kind === 'conflict') {
    return refuse('start_conflict');
  }
  if (earlier.kind === 'replayed') {
    return await replayOf(tx, input, actor, earlier.storyId);
  }
  const found = config.release.resolveExperience(pin);
  if (found.status !== 'ok') {
    return refuse('experience_unavailable');
  }
  const experience = found.value;
  const profilePin = await resolveBuiltinRelease(
    tx,
    experience.recommendedProfile,
  );
  if (profilePin === undefined) {
    return refuse('profile_unavailable');
  }
  return await create(tx, config, actor, {
    input,
    experience,
    profilePin,
    source,
  });
}

/** SP-13, SP-14: the start's own transaction publishes passage 1. */
export async function preparedStart(
  config: StoryPlayConfig,
  actor: Actor,
  input: StartInput,
  source: Prepared,
): Promise<Result<Started>> {
  const parsed = pinSchema.safeParse(safeJson(source.pin));
  if (!parsed.success) {
    return refuse('invalid_input');
  }
  const outcome = await runPlain(config, (tx) =>
    body(tx, { config, actor, input, source, pin: parsed.data }),
  );
  if ('storyId' in outcome && !outcome.replayed) {
    await afterCommit(config, outcome.storyId);
  }
  return outcome;
}
