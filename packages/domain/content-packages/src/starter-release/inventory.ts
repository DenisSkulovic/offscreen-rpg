import { z } from 'zod';
import {
  contentHashSchema,
  releaseVersionSchema,
  starterKeySchema,
} from '../shared/document-schema.js';

const starterReleasesFormat = 'offscreen.starter-releases.v1';

const starterReleaseKindSchema = z.enum(['template', 'experience']);

export type StarterReleaseKind = z.infer<typeof starterReleaseKindSchema>;

/** One string per (kind, key, version): the inventory's identity of an item. */
export function inventoryIdentity(
  kind: StarterReleaseKind,
  item: { readonly key: string; readonly version: number },
): string {
  return `${kind} ${item.key}@${String(item.version)}`;
}

export const starterReleaseInventorySchema = z
  .strictObject({
    format: z.literal(starterReleasesFormat),
    entries: z.array(
      z.strictObject({
        kind: starterReleaseKindSchema,
        key: starterKeySchema,
        version: releaseVersionSchema,
        digest: contentHashSchema,
        listed: z.boolean(),
      }),
    ),
  })
  .refine(
    (value) =>
      new Set(
        value.entries.map((entry) => inventoryIdentity(entry.kind, entry)),
      ).size === value.entries.length,
    { error: 'A (kind, key, version) may appear once in the inventory' },
  );

export type StarterReleaseInventory = z.infer<
  typeof starterReleaseInventorySchema
>;

export interface StarterPin {
  readonly key: string;
  readonly version: number;
  readonly digest: string;
}

export type StarterReleaseErrorCode =
  'release-incomplete' | 'release-mismatch' | 'release-unrecorded';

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
  const identity = inventoryIdentity(kind, item);
  const entry = inventory.entries.find(
    (candidate) => inventoryIdentity(candidate.kind, candidate) === identity,
  );
  if (!entry) {
    throw new StarterReleaseError(
      'release-unrecorded',
      `${identity} has no inventory entry`,
    );
  }
  if (entry.digest !== item.digest) {
    throw new StarterReleaseError(
      'release-mismatch',
      `${identity} computed ${item.digest} but the inventory declares ${entry.digest}`,
    );
  }
  return entry.listed;
}

/**
 * Requires every listed entry to be an item that was read and matched its
 * entry. Delisted entries may have no files.
 */
export function requireListedItems(
  inventory: StarterReleaseInventory,
  matched: ReadonlySet<string>,
): void {
  for (const entry of inventory.entries) {
    const identity = inventoryIdentity(entry.kind, entry);
    if (entry.listed && !matched.has(identity)) {
      throw new StarterReleaseError(
        'release-incomplete',
        `${identity} is listed but no such item is in the release`,
      );
    }
  }
}
