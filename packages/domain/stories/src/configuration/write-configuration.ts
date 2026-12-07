import type { Tx } from '@offscreen/document-collections';
import {
  storyConfiguration,
  storyConfigurationReference,
} from '../db/tables.js';
import type { CreationOrigin } from '../stories/schemas.js';
import type { StoredCreativeSettings } from './creative-settings.js';
import type { ResolvedReference } from './references.js';

/** Direction is stored as a JSON string literal: TEXT cannot hold NUL, JSON escapes it exactly. */
export const encodeDirection = (direction: string): string =>
  JSON.stringify(direction);

export function decodeDirection(stored: string): string {
  const value: unknown = JSON.parse(stored);
  if (typeof value !== 'string')
    throw new Error('stored direction is not a JSON string');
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
    references: readonly ResolvedReference[];
    creativeSettings: StoredCreativeSettings;
    /** Revision 1 only. */
    origin?: CreationOrigin | undefined;
  },
): Promise<void> {
  const template =
    input.origin?.kind === 'template' ? input.origin.pin : undefined;
  const prepared =
    input.origin?.kind === 'prepared' ? input.origin.pin : undefined;
  await tx.insert(storyConfiguration).values({
    storyId: input.storyId,
    revision: input.revision,
    profileId: input.profileId,
    profileRevisionId: input.profileRevisionId,
    direction: encodeDirection(input.direction),
    creativeSettings: input.creativeSettings,
    settingsSchemaVersion: 1,
    templateKey: template?.key,
    templateVersion: template?.version,
    templateDigest: template?.digest,
    preparedKey: prepared?.key,
    preparedVersion: prepared?.version,
    preparedDigest: prepared?.digest,
  });
  if (input.references.length === 0) return;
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
