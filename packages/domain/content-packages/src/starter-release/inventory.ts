import { z } from 'zod';
import { contentHashSchema } from '../shared/document-schema.js';

export const starterReleasesFormat = 'offscreen.starter-releases.v1';

export const starterReleaseKindSchema = z.enum(['template', 'experience']);

export const starterReleaseInventorySchema = z
  .strictObject({
    format: z.literal(starterReleasesFormat),
    entries: z.array(
      z.strictObject({
        kind: starterReleaseKindSchema,
        key: z.string().regex(/^[a-z0-9-]{1,64}$/),
        version: z.number().int().positive(),
        digest: contentHashSchema,
        listed: z.boolean(),
      }),
    ),
  })
  .refine(
    (value) =>
      new Set(
        value.entries.map(
          (entry) => `${entry.kind}\u0000${entry.key}\u0000${entry.version}`,
        ),
      ).size === value.entries.length,
    { message: 'A (kind, key, version) may appear once in the inventory' },
  );

export type StarterReleaseInventory = z.infer<
  typeof starterReleaseInventorySchema
>;
export type StarterReleaseKind = z.infer<typeof starterReleaseKindSchema>;

export interface StarterPin {
  key: string;
  version: number;
  digest: string;
}

export type StarterReleaseErrorCode = 'release-mismatch' | 'release-unrecorded';

export class StarterReleaseError extends Error {
  readonly code: StarterReleaseErrorCode;

  constructor(code: StarterReleaseErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'StarterReleaseError';
    this.code = code;
  }
}

/**
 * Requires the current item to have an inventory entry with the same
 * (kind, key, version) and digest, and returns whether it is listed.
 */
export function requireInventoryEntry(
  inventory: StarterReleaseInventory,
  kind: StarterReleaseKind,
  item: StarterPin,
): boolean {
  const entry = inventory.entries.find(
    (candidate) =>
      candidate.kind === kind &&
      candidate.key === item.key &&
      candidate.version === item.version,
  );
  if (!entry) {
    throw new StarterReleaseError(
      'release-unrecorded',
      `${kind} ${item.key}@${item.version} has no inventory entry`,
    );
  }
  if (entry.digest !== item.digest) {
    throw new StarterReleaseError(
      'release-mismatch',
      `${kind} ${item.key}@${item.version} computed ${item.digest} but the inventory declares ${entry.digest}`,
    );
  }
  return entry.listed;
}
