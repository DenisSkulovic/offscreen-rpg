import type { Actor } from '@offscreen/document-collections';
import {
  defaultProfile,
  resolveBuiltinRelease,
  requireSelectableProfileInTransaction,
  type ProfilePin,
} from '@offscreen/storyteller';
import type { Tx } from '@offscreen/db';
import {
  resolveReferences,
  type ResolvedReference,
} from '../configuration/references.js';
import {
  COPY_FIRST,
  PROFILE_NOT_AVAILABLE,
  StoryCreationRefused,
  refUnavailable,
} from './results.js';
import type { CreationOrigin } from './schemas.js';

/**
 * `default` is the current default profile revision, `recommended` the revision of the
 * prepared origin's recommended release; a named pin is itself.
 */
async function chosenPin(
  tx: Tx,
  profile: 'default' | 'recommended' | ProfilePin,
  origin: CreationOrigin | undefined,
): Promise<ProfilePin | undefined> {
  if (profile === 'recommended') {
    const release =
      origin?.kind === 'prepared' ? origin.recommendedProfile : undefined;
    return release === undefined
      ? undefined
      : await resolveBuiltinRelease(tx, release);
  }
  if (profile !== 'default') {
    return profile;
  }
  const current = await defaultProfile(tx);
  return current.status === 'available' ? current.pin : undefined;
}

/**
 * The stored results of a creation's choices: the profile revision the caller named (or the
 * current default) and each reference at its current edition, both admitted for the actor.
 * Every refusal throws `StoryCreationRefused` so the caller's savepoint rolls back.
 */
export async function resolveChoices(
  tx: Tx,
  actor: Actor,
  choices: {
    readonly profile: 'default' | 'recommended' | ProfilePin;
    readonly references: readonly string[];
  },
  origin: CreationOrigin | undefined,
): Promise<{ pin: ProfilePin; references: ResolvedReference[] }> {
  const named = await chosenPin(tx, choices.profile, origin);
  if (named === undefined) {
    throw new StoryCreationRefused(PROFILE_NOT_AVAILABLE);
  }
  const selection = await requireSelectableProfileInTransaction(
    tx,
    actor.userId,
    named,
  );
  if (selection.status === 'copy-first') {
    throw new StoryCreationRefused(COPY_FIRST);
  }
  if (selection.status === 'not-available') {
    throw new StoryCreationRefused(PROFILE_NOT_AVAILABLE);
  }
  const resolved = await resolveReferences(
    tx,
    actor,
    choices.references.map((collectionId) => ({
      collectionId,
      edition: 'current',
    })),
    new Map(),
  );
  if ('unavailableAt' in resolved) {
    throw new StoryCreationRefused(refUnavailable(resolved.unavailableAt));
  }
  return { pin: selection.pin, references: resolved };
}
