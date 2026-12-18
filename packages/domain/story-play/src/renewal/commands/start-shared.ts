import { and, eq, max } from 'drizzle-orm';
import { collectionEdition } from '@offscreen/document-collections/db';
import {
  lockStoryRoot,
  readCaptureForAdmission,
  readCreation,
} from '@offscreen/stories';
import type { ProfilePin } from '@offscreen/storyteller';
import { storytellerProfileRevision } from '@offscreen/storyteller/db';
import type { StartInput } from '../schemas/shapes.js';
import { mayPlay, openingStep, storySetting } from './story.js';
import {
  refuse,
  type Actor,
  type Refusal,
  type Result,
  type Tx,
} from './shared.js';

export interface Started {
  readonly storyId: string;
  readonly stepId: string | null;
  readonly replayed: boolean;
}

export type Prepared = Extract<StartInput['source'], { kind: 'prepared' }>;
export type Prompt = Extract<StartInput['source'], { kind: 'prompt' }>;

export async function namedProfile(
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
export async function currentEditions(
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
export async function earlierCreation(tx: Tx, actor: Actor, key: string) {
  const existing = await readCreation(tx, actor, key);
  if (existing === undefined) {
    return undefined;
  }
  await lockStoryRoot(tx, existing.storyId);
  if (!(await mayPlay(tx, actor, existing.storyId))) {
    return { removed: true as const };
  }
  const first = await readCaptureForAdmission(tx, existing.storyId, 1);
  return {
    removed: false as const,
    storyId: existing.storyId,
    profile: {
      profileId: first.profile.profileId,
      revisionId: first.profile.revisionId,
    },
    origin: first.origin,
    references: first.references,
  };
}

/** Stories' value outcomes of a creation, as this command's refusals (SP-12, SP-39). */
export function valueRefusal(kind: string, prepared: boolean): Refusal {
  switch (kind) {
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
      return refuse('invalid_input');
  }
}

/** The result of a repeated start: the stored story and step, or a conflict (SP-16). */
export async function replayOf(
  tx: Tx,
  input: StartInput,
  storyId: string,
): Promise<Result<Started>> {
  const setting = await storySetting(tx, storyId);
  if (
    setting === undefined ||
    setting.mode !== input.mode ||
    setting.inspect !== (input.inspect === true)
  ) {
    return refuse('start_conflict');
  }
  const step = await openingStep(tx, storyId);
  return { storyId, stepId: step?.id ?? null, replayed: true };
}
