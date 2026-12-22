import type { Tx } from '@offscreen/db';
import {
  storyConfiguration,
  storyConfigurationReference,
} from '../db/tables.js';
import type { ResolvedReference } from './references.js';

/** Direction is stored as a JSON string literal: TEXT cannot hold NUL, JSON escapes it exactly. */
export const encodeDirection = (direction: string): string =>
  JSON.stringify(direction);

export function decodeDirection(stored: string): string {
  const value: unknown = JSON.parse(stored);
  if (typeof value !== 'string') {
    throw new Error('stored direction is not a JSON string');
  }
  return value;
}

/** Inserts one immutable configuration revision with its reference rows. */
export async function writeConfiguration(
  tx: Tx,
  input: {
    storyId: string;
    revision: number;
    profileId: string;
    profileRevisionId: string;
    direction: string;
    storytellerPrompt?: string | null | undefined;
    references: readonly ResolvedReference[];
  },
): Promise<void> {
  await tx.insert(storyConfiguration).values({
    storyId: input.storyId,
    revision: input.revision,
    profileId: input.profileId,
    profileRevisionId: input.profileRevisionId,
    direction: encodeDirection(input.direction),
    storytellerPrompt: input.storytellerPrompt,
  });
  if (input.references.length === 0) {
    return;
  }
  await tx.insert(storyConfigurationReference).values(
    input.references.map((ref) => ({
      storyId: input.storyId,
      configurationRevision: input.revision,
      collectionId: ref.collectionId,
      edition: ref.edition,
      alias: ref.alias,
    })),
  );
}
