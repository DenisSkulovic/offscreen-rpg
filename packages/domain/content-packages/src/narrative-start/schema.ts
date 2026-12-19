import {
  CREATIVE_SETTINGS_LIMITS,
  INVENTION_DOMAINS,
  INVENTION_PRESETS,
  inventionSchema,
} from '@offscreen/stories/schemas';
import { z } from 'zod';
import {
  contentHashSchema,
  humanTextSchema,
  releaseVersionSchema,
  starterKeySchema,
} from '../shared/document-schema.js';

const documentPathSchema = z
  .string()
  .max(320)
  .refine(
    (value) =>
      value.startsWith('documents/') &&
      value.endsWith('.md') &&
      !value.includes('\\') &&
      !value.includes('\u0000') &&
      value
        .split('/')
        .every((part) => part !== '' && part !== '.' && part !== '..'),
    { error: 'Narrative-start documents must be normalized documents/*.md' },
  );

const lockSchema = z
  .string()
  .regex(new RegExp(`^invention\\.(${INVENTION_DOMAINS.join('|')})$`), {
    error: 'Unsupported narrative-start lock',
  });

/** What a participant may adjust before the story starts (CPK-2). */
const adjustmentSchema = z
  .string()
  .regex(
    new RegExp(
      `^(writer-settings|invention\\.(${INVENTION_DOMAINS.join('|')}))$`,
    ),
    { error: 'Unsupported narrative-start adjustment' },
  );

const narrativeStartFormat = 'offscreen.narrative-start.v1';

export const experienceDescriptorSchema = z
  .strictObject({
    format: z.literal(narrativeStartFormat),
    key: starterKeySchema,
    version: releaseVersionSchema,
    title: humanTextSchema(160),
    summary: humanTextSchema(512),
    start: z.literal('START.md'),
    documents: z
      .array(
        z.strictObject({
          path: documentPathSchema,
          title: humanTextSchema(160),
        }),
      )
      .min(1)
      .max(32),
    opening: z.strictObject({
      file: z.literal('opening.md'),
      offeredIntentions: z
        .array(
          z.strictObject({
            label: humanTextSchema(80),
            text: humanTextSchema(500),
          }),
        )
        .min(1)
        .max(4),
    }),
    inventionMaximum: inventionSchema,
    recommendedInvention: inventionSchema,
    inventionPreset: z.enum(INVENTION_PRESETS),
    adjustments: z.array(adjustmentSchema).max(INVENTION_DOMAINS.length + 1),
    locks: z.array(lockSchema).max(CREATIVE_SETTINGS_LIMITS.locks),
    recommendedProfile: z.strictObject({
      key: starterKeySchema,
      sourceSequence: z.number().int().positive(),
      digest: contentHashSchema,
    }),
  })
  .refine(
    (value) =>
      new Set(value.documents.map((document) => document.path)).size ===
      value.documents.length,
    { error: 'Narrative-start document paths must be unique' },
  )
  .refine(
    (value) => new Set(value.adjustments).size === value.adjustments.length,
    { error: 'Narrative-start adjustments must be unique' },
  )
  .refine((value) => value.adjustments.every((a) => !value.locks.includes(a)), {
    error: 'A locked invention domain cannot be adjustable',
  })
  .refine((value) => new Set(value.locks).size === value.locks.length, {
    error: 'Narrative-start locks must be unique',
  });

export type ExperienceDescriptor = z.infer<typeof experienceDescriptorSchema>;
