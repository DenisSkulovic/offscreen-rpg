import { z } from 'zod';
import { FEATURE_NAMES } from './feature.types.js';

/* Input bounds (ENT-17) of every call. */

const bytes = (max: number) =>
  z.string().refine((value) => {
    const length = Buffer.byteLength(value, 'utf8');
    return length >= 1 && length <= max;
  });
const userId = bytes(256);
const feature = z.enum(FEATURE_NAMES);

export const accountSchema = z.strictObject({ userId });
export const lookupSchema = z.strictObject({ userId, feature });
export const changeSchema = z.strictObject({
  changeId: z.uuid(),
  userId,
  feature,
  held: z.boolean(),
  /** The feature's current version, or null for a feature never changed. */
  expectedVersion: z.int().min(1).nullable(),
  operator: bytes(256),
  reason: bytes(1000),
});

export type Change = z.output<typeof changeSchema>;

/** `feature` is any name: one outside the catalog refuses with `invalid_input` (ENT-1). */
export type SetFeatureInput = Omit<z.input<typeof changeSchema>, 'feature'> & {
  readonly feature: string;
};
