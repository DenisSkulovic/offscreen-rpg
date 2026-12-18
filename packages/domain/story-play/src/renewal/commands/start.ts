import { randomUUID } from 'node:crypto';
import { and, eq, max } from 'drizzle-orm';
import type { PreparedNarrativeStart } from '@offscreen/content-packages';
import { collectionEdition } from '@offscreen/document-collections/db';
import {
  createStoryInTransaction,
  readCaptureForAdmission,
  readCreation,
  type CreationOrigin,
} from '@offscreen/stories';
import { UNTITLED_STORY_TITLE } from '@offscreen/stories/schemas';
import {
  defaultProfile,
  resolveBuiltinRelease,
  type ProfilePin,
} from '@offscreen/storyteller';
import { storytellerProfileRevision } from '@offscreen/storyteller/db';
import { lockStoryRoot } from '@offscreen/stories';
import { z } from 'zod';
import { storyStep } from '../db/tables/progression.js';
import { publishPrepared } from '../publication/publish-prepared.js';
import {
  startInputSchema,
  type Customization,
  type StartInput,
} from '../schemas/shapes.js';
import {
  admitAttempt,
  requireAdmissible,
  requireModeOffered,
} from './admit.js';
import { afterCommit, runFunded, runPlain } from './run.js';
import { mayPlay, openingStep } from './story.js';
import {
  Refused,
  captureOf,
  refuse,
  type Actor,
  type Refusal,
  type Result,
  type StoryPlayConfig,
  type Tx,
} from './shared.js';

export interface Started {
  readonly storyId: string;
  readonly stepId: string | null;
  readonly replayed: boolean;
}

const pinSchema = z.strictObject({
  key: z.string(),
  version: z.int(),
  digest: z.string(),
});

const broad = {
  characters: 'broad',
  places: 'broad',
  groups: 'broad',
  worldElements: 'broad',
  history: 'broad',
} as const;

/** What the Stories creation is called with, and the origin it is trusted with. */
interface Creation {
  readonly input: Record<string, unknown>;
  readonly origin?: CreationOrigin;
}

type Prepared = Extract<StartInput['source'], { kind: 'prepared' }>;
type Prompt = Extract<StartInput['source'], { kind: 'prompt' }>;

async function named(
  tx: Tx,
  profile: NonNullable<Prompt['profile']>,
): Promise<ProfilePin | undefined> {
  const [row] = await tx
    .select({ id: storytellerProfileRevision.id })
    .from(storytellerProfileRevision)
    .where(
      and(
        eq(storytellerProfileRevision.profileId, profile.id),
        eq(storytellerProfileRevision.revision, profile.revision),
      ),
    );
  return row && { profileId: profile.id, revisionId: row.id };
}

/** The current edition of each named reference Library; one that has none is unavailable. */
async function referencesOf(
  tx: Tx,
  ids: readonly string[],
): Promise<{ collectionId: string; edition: number }[] | undefined> {
  const found: { collectionId: string; edition: number }[] = [];
  for (const collectionId of ids) {
    const [row] = await tx
      .select({ edition: max(collectionEdition.edition) })
      .from(collectionEdition)
      .where(eq(collectionEdition.collectionId, collectionId));
    if (row?.edition == null) {
      return undefined;
    }
    found.push({ collectionId, edition: row.edition });
  }
  return found;
}

/** A story of this key that already exists answers with its own first pins (SP-16, SP-22). */
async function earlierCreation(tx: Tx, actor: Actor, key: string) {
  const existing = await readCreation(tx, actor, key);
  if (existing === undefined) {
    return undefined;
  }
  await lockStoryRoot(tx, existing.storyId);
  if (!(await mayPlay(tx, actor, existing.storyId))) {
    return { storyId: existing.storyId, removed: true as const };
  }
  const first = await readCaptureForAdmission(tx, existing.storyId, 1);
  return {
    storyId: existing.storyId,
    removed: false as const,
    profile: first.profile,
    origin: first.origin,
    references: first.references,
  };
}

function promptCreation(
  input: StartInput,
  source: Prompt,
  profilePin: ProfilePin,
  references: { collectionId: string; edition: number }[],
): Creation {
  return {
    input: {
      operationId: input.clientKey,
      title: UNTITLED_STORY_TITLE,
      profilePin,
      direction: source.prompt,
      references,
      creativeSettings: {
        overrides: {},
        invention: broad,
        inventionPreset: 'open-world',
        inventionCeiling: broad,
      },
    },
  };
}

function preparedCreation(
  input: StartInput,
  source: Prepared,
  experience: PreparedNarrativeStart,
  profilePin: ProfilePin,
): Creation {
  const customization: Customization = source.customization ?? {
    overrides: {},
    invention: experience.recommendedInvention,
    inventionPreset: experience.inventionPreset,
  };
  return {
    input: {
      operationId: input.clientKey,
      title: experience.title,
      profilePin,
      direction: experience.start.text,
      references: [],
      creativeSettings: customization,
    },
    origin: {
      kind: 'prepared',
      pin: {
        key: experience.key,
        version: experience.version,
        digest: experience.digest,
      },
      inventionCeiling: experience.inventionMaximum,
      releaseInvention: experience.recommendedInvention,
      locks: [...experience.locks].sort(),
    },
  };
}

/** Stories' value outcomes of a creation, as this command's refusals (SP-12, SP-39). */
function valueRefusal(kind: string, prepared: boolean): Refusal | undefined {
  switch (kind) {
    case 'invalid-input':
      return refuse('invalid_input');
    case 'invalid-settings':
      return prepared
        ? refuse('customization_not_offered')
        : refuse('invalid_input');
    case 'operation-conflict':
      return refuse('start_conflict');
    case 'not-available':
    case 'copy-first':
      return refuse('not_found');
    default:
      return undefined;
  }
}

/** The result of a repeated start: the stored story and step, or a conflict (SP-16). */
async function replayOf(
  tx: Tx,
  input: StartInput,
  storyId: string,
): Promise<Result<Started>> {
  const step = await openingStep(tx, storyId);
  if (
    step !== undefined &&
    (step.mode !== input.mode || step.inspect !== (input.inspect === true))
  ) {
    return refuse('start_conflict');
  }
  return { storyId, stepId: step?.id ?? null, replayed: true };
}

async function preparedStart(
  config: StoryPlayConfig,
  actor: Actor,
  input: StartInput,
  source: Prepared,
): Promise<Result<Started>> {
  const parsed = pinSchema.safeParse(safeJson(source.pin));
  if (!parsed.success) {
    return refuse('invalid_input');
  }
  const pin = parsed.data;
  const outcome = await runPlain(config, async (tx) => {
    const earlier = await earlierCreation(tx, actor, input.clientKey);
    if (earlier?.removed) {
      return refuse('not_found');
    }
    const found = config.release.resolveExperience(pin);
    if (found.status !== 'ok') {
      const same =
        earlier?.origin.prepared?.key === pin.key &&
        earlier.origin.prepared.version === pin.version &&
        earlier.origin.prepared.digest === pin.digest;
      return same
        ? await replayOf(tx, input, earlier.storyId)
        : refuse('experience_unavailable');
    }
    const experience = found.value;
    const profilePin =
      earlier?.profile ??
      (await resolveBuiltinRelease(tx, experience.recommendedProfile));
    if (profilePin === undefined) {
      return refuse('profile_unavailable');
    }
    const creation = preparedCreation(input, source, experience, profilePin);
    const created = await createStoryInTransaction(
      tx,
      actor,
      creation.input,
      creation.origin,
    );
    if (created.kind !== 'created') {
      return valueRefusal(created.kind, true) ?? refuse('invalid_input');
    }
    if (created.replayed) {
      return await replayOf(tx, input, created.storyId);
    }
    await lockStoryRoot(tx, created.storyId);
    const capture = await readCaptureForAdmission(tx, created.storyId, 1);
    await publishPrepared(tx, {
      storyId: created.storyId,
      experience,
      capture,
      publishedAt: config.clock(),
    });
    return { storyId: created.storyId, stepId: null, replayed: false };
  });
  if ('storyId' in outcome && !outcome.replayed) {
    await afterCommit(config, outcome.storyId);
  }
  return outcome;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function promptStart(
  config: StoryPlayConfig,
  actor: Actor,
  input: StartInput,
  source: Prompt,
): Promise<Result<Started>> {
  const outcome = await runFunded(config, async (tx, fin) => {
    const earlier = await earlierCreation(tx, actor, input.clientKey);
    if (earlier?.removed) {
      return refuse('not_found');
    }
    let profilePin: ProfilePin | undefined = earlier?.profile;
    if (source.profile !== undefined) {
      profilePin = await named(tx, source.profile);
    } else if (profilePin === undefined) {
      const fallback = await defaultProfile(config.db);
      profilePin = fallback.status === 'available' ? fallback.pin : undefined;
    }
    if (profilePin === undefined) {
      return refuse('profile_unavailable');
    }
    const wanted = source.references ?? [];
    const kept = earlier?.references.map((r) => r.collectionId) ?? [];
    const sameLibraries =
      wanted.length === kept.length && wanted.every((id) => kept.includes(id));
    const references =
      earlier !== undefined && sameLibraries
        ? earlier.references.map(({ collectionId, edition }) => ({
            collectionId,
            edition,
          }))
        : await referencesOf(tx, wanted);
    if (references === undefined) {
      return refuse('not_found');
    }
    const creation = promptCreation(input, source, profilePin, references);
    const created = await createStoryInTransaction(tx, actor, creation.input);
    if (created.kind !== 'created') {
      return valueRefusal(created.kind, false) ?? refuse('invalid_input');
    }
    if (created.replayed) {
      return await replayOf(tx, input, created.storyId);
    }
    const { storyId } = created;
    // Any refusal from here on is thrown, so Stories' creation rolls back with it (SP-19).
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
    const stepId = randomUUID();
    await tx.insert(storyStep).values({
      id: stepId,
      storyId,
      base: 0,
      kind: 'opening',
      mode: input.mode,
      inspect: input.inspect === true,
      configurationRevision: capture.configurationRevision,
      capture: captureOf(capture),
    });
    const attemptId = await admitAttempt(tx, fin, config, actor, {
      stepId,
      storyId,
      number: 1,
      kind: 'opening',
      mode: input.mode,
      cap,
    });
    return { storyId, stepId, replayed: false, attemptId };
  });
  if ('attemptId' in outcome) {
    await afterCommit(config, outcome.storyId, outcome.attemptId);
    const { attemptId: _started, ...started } = outcome;
    return started;
  }
  return outcome;
}

export async function start(
  config: StoryPlayConfig,
  actor: Actor,
  raw: unknown,
): Promise<Result<Started>> {
  const parsed = startInputSchema.safeParse(raw);
  if (!parsed.success) {
    return refuse('invalid_input');
  }
  const input = parsed.data;
  return input.source.kind === 'prepared'
    ? await preparedStart(config, actor, input, input.source)
    : await promptStart(config, actor, input, input.source);
}
