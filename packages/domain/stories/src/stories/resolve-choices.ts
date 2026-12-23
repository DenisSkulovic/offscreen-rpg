import type { Actor } from '@offscreen/document-collections';
import {
  createProfilePinServices,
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

const storyteller = createProfilePinServices();

/** `default` is the current default profile revision; a named pin is itself. */
async function chosenPin(
  tx: Tx,
  profile: 'default' | ProfilePin,
): Promise<ProfilePin | undefined> {
  if (profile !== 'default') {
    return profile;
  }
  const current = await storyteller.defaultProfile.find(tx);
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
    readonly profile: 'default' | ProfilePin;
    readonly references: readonly string[];
  },
): Promise<{ pin: ProfilePin; references: ResolvedReference[] }> {
  const named = await chosenPin(tx, choices.profile);
  if (named === undefined) {
    throw new StoryCreationRefused(PROFILE_NOT_AVAILABLE);
  }
  const selection = await storyteller.selection.requireSelectable(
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
