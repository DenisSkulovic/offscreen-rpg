import { eq, max } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import { collectionEdition } from '@offscreen/document-collections/db';
import {
  defaultProfile,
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

/** `default` is the current default profile revision; a named pin is itself. */
async function chosenPin(
  tx: Tx,
  profile: 'default' | ProfilePin,
): Promise<ProfilePin | undefined> {
  if (profile !== 'default') {
    return profile;
  }
  const current = await defaultProfile(tx);
  return current.status === 'available' ? current.pin : undefined;
}

/** Each collection at its current edition; the request position of the first with none. */
async function currentEditions(
  tx: Tx,
  ids: readonly string[],
): Promise<{ collectionId: string; edition: number }[]> {
  const editions: { collectionId: string; edition: number }[] = [];
  for (const [position, collectionId] of ids.entries()) {
    const [row] = await tx
      .select({ edition: max(collectionEdition.edition) })
      .from(collectionEdition)
      .where(eq(collectionEdition.collectionId, collectionId));
    if (row?.edition == null) {
      throw new StoryCreationRefused(refUnavailable(position));
    }
    editions.push({ collectionId, edition: row.edition });
  }
  return editions;
}

/**
 * The stored results of a creation's choices: the profile revision the caller named (or the
 * current default) and each reference at its current edition, both admitted for the actor.
 * Every refusal throws `StoryCreationRefused` so the caller's savepoint rolls back.
 */
export async function resolveChoices(
  tx: Tx,
  actor: Actor,
  profile: 'default' | ProfilePin,
  references: readonly string[],
): Promise<{ pin: ProfilePin; references: ResolvedReference[] }> {
  const named = await chosenPin(tx, profile);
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
    await currentEditions(tx, references),
    new Map(),
  );
  if ('unavailableAt' in resolved) {
    throw new StoryCreationRefused(refUnavailable(resolved.unavailableAt));
  }
  return { pin: selection.pin, references: resolved };
}
