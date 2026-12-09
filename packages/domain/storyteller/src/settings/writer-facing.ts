import { z } from 'zod';

const LONE_SURROGATE = /\p{Cs}/u;

/** Stored text: no lone surrogates (not UTF-8 encodable) and no NUL (refused by PostgreSQL). */
export const wellFormed = (value: string) =>
  !LONE_SURROGATE.test(value) && !value.includes('\0');

const boundedString = (maxUnits: number) =>
  z.string().refine((v) => v.length <= maxUnits && wellFormed(v));

const nonblankTag = (maxUnits: number) =>
  z
    .string()
    .refine(
      (v) => v.length <= maxUnits && v.trim().length > 0 && wellFormed(v),
    );

const uniqueNonblankTags = (maxCount: number, maxUnits: number) =>
  z
    .array(nonblankTag(maxUnits))
    .max(maxCount)
    .refine((tags) => new Set(tags).size === tags.length);

const toneSchema = z.strictObject({
  tags: uniqueNonblankTags(8, 40),
  guidance: boundedString(1000).optional(),
});

const activityEmphasisSchema = z.strictObject({
  ordered: uniqueNonblankTags(6, 40),
  guidance: boundedString(500).optional(),
});

const dramaticRhythmSchema = z.strictObject({
  policy: z.enum(['quiet', 'balanced', 'eventful']),
  guidance: boundedString(500).optional(),
});

const narrativeInitiativeSchema = z.strictObject({
  policy: z.enum(['respond', 'cultivate', 'directed', 'none']),
  guidance: boundedString(500).optional(),
});

const surpriseCharacterSchema = z.strictObject({
  guidance: boundedString(500).optional(),
});

export const writerFacingSettingsSchema = z.strictObject({
  tone: toneSchema.optional(),
  activityEmphasis: activityEmphasisSchema.optional(),
  dramaticRhythm: dramaticRhythmSchema.optional(),
  narrativeInitiative: narrativeInitiativeSchema.optional(),
  surpriseCharacter: surpriseCharacterSchema.optional(),
});

export type WriterFacingSettingsV1 = z.infer<typeof writerFacingSettingsSchema>;

/** Canonical stored form: null means no direction (including an empty object). */
export function canonicalCreativeDefaults(
  value: WriterFacingSettingsV1 | null,
): WriterFacingSettingsV1 | null {
  if (value === null || Object.keys(value).length === 0) {
    return null;
  }
  return value;
}
