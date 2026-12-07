import { z } from 'zod';
import {
  contentHashSchema,
  logicalDocumentPathSchema,
} from '../shared/document-schema.js';

export const INVENTION_DOMAINS = [
  'characters',
  'places',
  'groups',
  'worldElements',
  'history',
] as const;

/** Ordered from most to least restrictive. */
export const INVENTION_LEVELS = [
  'reference-only',
  'compatible-additions',
  'broad',
] as const;

export type InventionDomain = (typeof INVENTION_DOMAINS)[number];
export type InventionLevel = (typeof INVENTION_LEVELS)[number];

export const inventionDomainSchema = z.enum(INVENTION_DOMAINS);
export const inventionLevelSchema = z.enum(INVENTION_LEVELS);

const inventionRecordSchema = z.strictObject({
  characters: inventionLevelSchema,
  places: inventionLevelSchema,
  groups: inventionLevelSchema,
  worldElements: inventionLevelSchema,
  history: inventionLevelSchema,
});

const documentPathSchema = logicalDocumentPathSchema.refine(
  (value) => value.startsWith('documents/') && value.endsWith('.md'),
  { message: 'Narrative-start documents must be documents/*.md' },
);

export const narrativeStartFormat = 'offscreen.narrative-start.v1';

export const experienceDescriptorSchema = z
  .strictObject({
    format: z.literal(narrativeStartFormat),
    key: z.string().regex(/^[a-z0-9-]{1,64}$/),
    version: z.number().int().positive(),
    title: z.string().min(1).max(160),
    summary: z.string().min(1).max(512),
    start: z.literal('START.md'),
    documents: z
      .array(
        z.strictObject({
          path: documentPathSchema,
          title: z.string().min(1).max(160),
        }),
      )
      .min(1)
      .max(32),
    opening: z.strictObject({
      file: z.literal('opening.md'),
      offeredIntentions: z
        .array(
          z.strictObject({
            label: z.string().min(1).max(80),
            text: z.string().min(1).max(500),
          }),
        )
        .min(1)
        .max(4),
    }),
    inventionMaximum: inventionRecordSchema,
    recommendedInvention: inventionRecordSchema,
    inventionPreset: z.string().min(1).max(64),
    locks: z.array(z.string().min(1).max(64)).max(16),
    recommendedProfile: z.strictObject({
      key: z.string().regex(/^[a-z0-9-]{1,64}$/),
      sourceSequence: z.number().int().positive(),
      digest: contentHashSchema,
    }),
  })
  .refine(
    (value) =>
      new Set(value.documents.map((document) => document.path)).size ===
      value.documents.length,
    { message: 'Narrative-start document paths must be unique' },
  );

export type ExperienceDescriptor = z.infer<typeof experienceDescriptorSchema>;
