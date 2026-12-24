import { z } from 'zod';
import {
  microusdSchema,
  optionSchema,
  stepStateSchema,
} from './shapes.schema.js';

/** The shapes of Story Play's reads and start outcomes, as the browser parses them (SP-150). */

export const contentStateSchema = z.enum(['present', 'erased', 'corrupt']);

/** SP-213: what a passage's illustration offers or shows; absent when the story's mode has no generator. */
export const illustrationSchema = z.discriminatedUnion('state', [
  z.strictObject({
    state: z.enum(['none', 'failed']),
    maximum: microusdSchema,
  }),
  z.strictObject({ state: z.literal('pending') }),
  z.strictObject({
    state: z.literal('shown'),
    width: z.int().min(1),
    height: z.int().min(1),
  }),
]);
export type Illustration = z.infer<typeof illustrationSchema>;

export const passageSchema = z.strictObject({
  number: z.int().min(1),
  title: z.string().optional(),
  text: z.string(),
  content: contentStateSchema,
  options: z.array(optionSchema),
  chosen: z.int().min(0).optional(),
  profile: z.strictObject({ id: z.string(), revision: z.int().min(1) }),
  edition: z.int().min(0),
  publishedAt: z.string(),
  illustration: illustrationSchema.optional(),
});
export type Passage = z.infer<typeof passageSchema>;

/** A listed passage carries its options, shown as inert text in the journal (SPW-28). */
export const passageSummarySchema = z.strictObject({
  number: z.int().min(1),
  title: z.string().optional(),
  preview: z.string(),
  options: z.array(optionSchema),
  publishedAt: z.string(),
});
export type PassageSummary = z.infer<typeof passageSummarySchema>;

export const storyViewSchema = z.strictObject({
  storyId: z.string(),
  title: z.string(),
  mode: z.enum(['live', 'scripted']),
  passage: passageSchema.nullable(),
  continuation: stepStateSchema.nullable(),
  next: z
    .strictObject({
      maximum: microusdSchema,
    })
    .nullable(),
});
export type StoryView = z.infer<typeof storyViewSchema>;

export const passagePageSchema = z.strictObject({
  items: z.array(passageSummarySchema),
  next: z.string().optional(),
});
export type PassagePage = z.infer<typeof passagePageSchema>;

export const storySummarySchema = z.strictObject({
  storyId: z.string(),
  title: z.string(),
  state: z.enum(['being_started', 'opening_failed', 'playable']),
  /** The Storyteller profile that writes the story (SP-97). */
  profileName: z.string(),
  /** Present when the opening failed (SP-97). */
  retry: z
    .strictObject({ attemptId: z.string(), maximum: microusdSchema })
    .optional(),
});
export type StorySummary = z.infer<typeof storySummarySchema>;

export const storyPageSchema = z.strictObject({
  items: z.array(storySummarySchema),
  next: z.string().optional(),
});
export type StoryPage = z.infer<typeof storyPageSchema>;

/** The state of a start, read by its client key (SP-18). */
export const startStateSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('not_found') }),
  z.strictObject({
    state: z.enum(['being_started', 'failed', 'playable']),
    storyId: z.string(),
    step: stepStateSchema.optional(),
  }),
]);
export type StartState = z.infer<typeof startStateSchema>;

/** What a start would draw at most (SP-200). */
export const startOfferSchema = z.strictObject({
  maximum: microusdSchema,
});
export type StartOffer = z.infer<typeof startOfferSchema>;

/** What a choice answers: the step it opened, or the one the same choice opened before (SP-22). */
export const chosenOptionSchema = z.strictObject({
  stepId: z.string(),
  replayed: z.boolean(),
});

/** What a retry answers: its attempt, or the one the same retry made before (SP-41). */
export const nextAttemptSchema = z.strictObject({
  attemptId: z.string(),
  replayed: z.boolean(),
});

/** What asking for an illustration answers: it, or the live one the passage already has. */
export const illustrationRequestedSchema = z.strictObject({
  illustrationId: z.string(),
  replayed: z.boolean(),
});
