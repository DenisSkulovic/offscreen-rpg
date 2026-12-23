import { z } from 'zod';
import {
  contentHashSchema,
  releaseVersionSchema,
  starterKeySchema,
} from '../descriptors/descriptor.schema.js';
import { inventoryIdentity } from './inventory-identity.rules.js';

const starterReleasesFormat = 'offscreen.starter-releases.v1';

const starterReleaseKindSchema = z.enum(['template', 'experience']);

export type StarterReleaseKind = z.infer<typeof starterReleaseKindSchema>;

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
