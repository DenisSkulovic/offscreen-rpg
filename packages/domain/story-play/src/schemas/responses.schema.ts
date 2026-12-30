import { z } from 'zod';
import {
  illustrationSchema,
  pictureSchema,
  type Illustration,
} from '@offscreen/illustrations/schemas';
import { sceneSchema, styledOptionSchema } from './look.schema.js';
import { stepStateSchema } from './shapes.schema.js';

/** The shapes of Story Play's reads and start outcomes, as the browser parses them (SP-150). */

export const contentStateSchema = z.enum(['present', 'erased', 'corrupt']);

export { illustrationSchema, type Illustration };

/** There only on the passage that ends its story (SP-437). */
const endsSchema = z.literal(true).optional();

export const passageSchema = z.strictObject({
  number: z.int().min(1),
  title: z.string().optional(),
  text: z.string(),
  content: contentStateSchema,
  options: z.array(styledOptionSchema),
  ends: endsSchema,
  /** Absent is neutral (SP-390), and so is one that the reader does not know (SPW-114). */
  scene: sceneSchema.optional().catch(undefined),
  chosen: z.int().min(0).optional(),
  profile: z.strictObject({ id: z.string(), revision: z.int().min(1) }),
  edition: z.int().min(0),
  publishedAt: z.string(),
  illustration: illustrationSchema.optional(),
  /** There only for a passage with offers (SP-422). */
  pictures: z.array(pictureSchema).optional(),
});
export type Passage = z.infer<typeof passageSchema>;

/** A listed passage carries its options, shown as inert text in the journal (SPW-28). */
export const passageSummarySchema = z.strictObject({
  number: z.int().min(1),
  title: z.string().optional(),
  preview: z.string(),
  options: z.array(styledOptionSchema),
  ends: endsSchema,
  publishedAt: z.string(),
  /** How many pictures are shown; there only for a passage with offers (SP-424). */
  pictures: z.int().min(0).max(8).optional(),
});
export type PassageSummary = z.infer<typeof passageSummarySchema>;

/**
 * Where a story stands before it begins (SP-373). `current` is the number of its current setup; each
 * command that is possible is given with what it names, and one that is not is absent.
 */
export const setupViewSchema = z.strictObject({
  current: z.int().min(1).nullable(),
  decisionOpen: z.boolean(),
  commands: z.strictObject({
    requestSetup: z
      .strictObject({
        stepId: z.uuid(),
        revision: z.int().min(1),
      })
      .optional(),
    changePrompt: z.strictObject({ revision: z.int().min(1) }).optional(),
    keepSetup: z
      .strictObject({ setup: z.int().min(1), revision: z.int().min(1) })
      .optional(),
    beginStory: z
      .strictObject({
        setup: z.int().min(1),
        revision: z.int().min(1),
      })
      .optional(),
  }),
});
export type SetupView = z.infer<typeof setupViewSchema>;

const storyPromptSchema = z.strictObject({
  revision: z.int().min(1),
  prompt: z.string(),
});

/** The current Story Prompt and, while a decision is open, the one to go back to (SP-383). */
export const storyPromptsSchema = z.strictObject({
  current: storyPromptSchema,
  earlier: storyPromptSchema.optional(),
});
export type StoryPrompts = z.infer<typeof storyPromptsSchema>;

/** How the setup of a story that has not begun stands, in a start and in the list (SP-378). */
const SETUP_STATES = ['being_set_up', 'set_up', 'setup_failed'] as const;
export type SetupState = (typeof SETUP_STATES)[number];

export const storyViewSchema = z.strictObject({
  storyId: z.string(),
  title: z.string(),
  mode: z.enum(['live', 'scripted']),
  passage: passageSchema.nullable(),
  continuation: stepStateSchema.nullable(),
  /** Whether an option of the passage can be chosen now (SP-91). */
  mayChoose: z.boolean(),
  /** There until the story begins. */
  setup: setupViewSchema.optional(),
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
  /** There for who may rename the story (SP-384). */
  mayRename: z.literal(true).optional(),
  state: z.enum([
    'being_started',
    'opening_failed',
    'playable',
    'ended',
    ...SETUP_STATES,
  ]),
  /** The Storyteller profile that writes the story (SP-97). */
  profileName: z.string(),
  /** Present when the opening failed (SP-97). */
  retry: z.strictObject({ attemptId: z.string() }).optional(),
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
    state: z.enum(['being_started', 'failed', 'playable', ...SETUP_STATES]),
    storyId: z.string(),
    step: stepStateSchema.optional(),
  }),
]);
export type StartState = z.infer<typeof startStateSchema>;

/** That a start in the mode asked for is offered (SP-200). */
export const startOfferSchema = z.strictObject({});
export type StartOffer = z.infer<typeof startOfferSchema>;

/** What a choice answers: the step it opened, or the one the same choice opened before (SP-22). */
export const chosenOptionSchema = z.strictObject({
  stepId: z.string(),
  replayed: z.boolean(),
});

/** What a changed Story Prompt answers: its revision (SP-365). */
export const changedPromptSchema = z.strictObject({
  revision: z.int().min(1),
});

/** What keeping a setup answers: its number (SP-367). */
export const keptSetupSchema = z.strictObject({ setup: z.int().min(1) });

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
