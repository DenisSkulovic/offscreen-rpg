import { z } from 'zod';

import { boundedText } from './feature.rules.js';
import { FEATURE_NAMES } from './feature.types.js';

export type Change = z.output<typeof changeSchema>;

/** `feature` is any name: one outside the catalog is refused, not a type error (ENT-22). */
export type SetFeatureInput = Readonly<
  Omit<z.input<typeof changeSchema>, 'feature'> & { readonly feature: string }
>;

const userId = boundedText(256);
const feature = z.enum(FEATURE_NAMES);

export const accountSchema = z.strictObject({ userId });
export const lookupSchema = z.strictObject({ userId, feature });
export const changeSchema = z.strictObject({
  changeId: z.uuid(),
  userId,
  feature,
  held: z.boolean(),
  /** The feature's current version, or `null` for a feature never changed. */
  expectedVersion: z.int().min(1).nullable(),
  operator: boundedText(256),
  reason: boundedText(1000),
});
