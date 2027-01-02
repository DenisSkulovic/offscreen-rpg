import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { profileBodySchema } from '@offscreen/storyteller/schemas';
import { z } from 'zod';

/** A decimal integer string: money never travels as a float. */
export const microusdSchema = z.string().regex(/^(0|[1-9]\d{0,17})$/);
export type Microusd = z.infer<typeof microusdSchema>;

export const MODES = ['live', 'scripted'] as const;
export const modeSchema = z.enum(MODES);
const clientKeySchema = z.string().min(1).max(STORY_LIMITS.keyChars);

const referenceSchema = z.uuid();
/** The largest number that an integer column of the database holds. */
const MAX_DATABASE_INTEGER = 2_147_483_647;

// Zod's own maximum counts characters; the bound is UTF-16 units (SP-17).
const promptSchema = z
  .string()
  .max(STORY_LIMITS.directionUnits)
  .refine((prompt) => prompt.length <= STORY_LIMITS.directionUnits);

export const startInputSchema = z
  .strictObject({
    clientKey: clientKeySchema,
    mode: modeSchema,
    prompt: promptSchema,
    profile: z
      .strictObject({
        id: z.uuid(),
        revision: z.int().min(1).max(MAX_DATABASE_INTEGER),
      })
      .optional(),
    /** Replaces the named profile's instructions for this story (SP-11). */
    storytellerPrompt: profileBodySchema.optional(),
    references: z
      .array(referenceSchema)
      .max(STORY_LIMITS.maxReferences)
      .optional(),
    inspect: z.literal(true).optional(),
    /** SP-443: the key of a starter whose prepared setup the story begins from. */
    starter: z
      .string()
      .regex(/^[a-z0-9-]{1,64}$/)
      .optional(),
  })
  .refine(
    (start) =>
      start.storytellerPrompt === undefined || start.profile !== undefined,
    { path: ['storytellerPrompt'], error: 'needs the profile it replaces' },
  );
export type StartInput = z.infer<typeof startInputSchema>;

export const chooseInputSchema = z.strictObject({
  storyId: z.uuid(),
  passage: z.int().min(1),
  option: z.int().min(0),
});
export type ChooseInput = z.infer<typeof chooseInputSchema>;

export const retryInputSchema = z.strictObject({
  storyId: z.uuid(),
  attemptId: z.uuid(),
});
export type RetryInput = z.infer<typeof retryInputSchema>;

const revisionSchema = z.int().min(1).max(MAX_DATABASE_INTEGER);
const setupNumberSchema = z.int().min(1).max(MAX_DATABASE_INTEGER);

/** Another setup, after the latest setup step, for the revision seen (SP-364). */
export const requestSetupInputSchema = z.strictObject({
  storyId: z.uuid(),
  stepId: z.uuid(),
  revision: revisionSchema,
});
export type RequestSetupInput = z.infer<typeof requestSetupInputSchema>;

/** Another Story Prompt, in place of the revision seen (SP-365). */
export const changePromptInputSchema = z.strictObject({
  storyId: z.uuid(),
  revision: revisionSchema,
  prompt: promptSchema,
});
export type ChangePromptInput = z.infer<typeof changePromptInputSchema>;

/** The current setup, kept for the revision seen (SP-367). */
export const keepSetupInputSchema = z.strictObject({
  storyId: z.uuid(),
  setup: setupNumberSchema,
  revision: revisionSchema,
});
export type KeepSetupInput = z.infer<typeof keepSetupInputSchema>;

/** The first passage, after the current setup, for the revision seen (SP-368). */
export const beginStoryInputSchema = z.strictObject({
  storyId: z.uuid(),
  setup: setupNumberSchema,
  revision: revisionSchema,
});
export type BeginStoryInput = z.infer<typeof beginStoryInputSchema>;

/** SP-420: an offer of a passage, and the latest attempt at it that the reader saw. */
export const requestOfferedIllustrationInputSchema = z.strictObject({
  storyId: z.uuid(),
  passage: z.int().min(1),
  offer: z.int().min(1).max(8),
  lastAttempt: z.uuid().nullable(),
});
export type RequestOfferedIllustrationInput = z.infer<
  typeof requestOfferedIllustrationInputSchema
>;

/** SP-193. */
const MAX_OPTION_LABEL = 120;
const MAX_OPTION_RISK = 500;

export const optionSchema = z.strictObject({
  label: z
    .string()
    .min(1)
    .max(MAX_OPTION_LABEL)
    .describe(
      `What the participant would attempt, at most ${String(MAX_OPTION_LABEL)} characters.`,
    ),
  risk: z
    .string()
    .max(MAX_OPTION_RISK)
    .describe(
      `Optional: what the participant's side knows of this option's cost and risk, at most ${String(MAX_OPTION_RISK)} characters.`,
    )
    .optional(),
});
export type Option = z.infer<typeof optionSchema>;

export const ACTIVITIES = [
  'orienting',
  'researching',
  'reading',
  'drafting',
  'revising',
  'submitting',
] as const;
export type Activity = (typeof ACTIVITIES)[number];

/** The codes that the story's own tools refuse a call with (SP-285). */
export const TOOL_REFUSALS = [
  'not-found',
  'invalid_query',
  'too-many-files',
  'file-too-large',
  'unsupported',
  'invalid-proposal',
] as const;
export type ToolRefusal = (typeof TOOL_REFUSALS)[number];

export const FAILURE_REASONS = [
  'work_limit',
  'deadline',
  'invalid_proposal',
  'model_failure',
  'cancelled',
  'paused',
] as const;
export type FailureReason = (typeof FAILURE_REASONS)[number];

export const stepStateSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('writing'), activity: z.enum(ACTIVITIES) }),
  z.strictObject({
    state: z.literal('failed'),
    reason: z.enum(FAILURE_REASONS),
    /** Absent for a setup that may not be tried again (SP-373). */
    retry: z.strictObject({ attemptId: z.uuid() }).optional(),
  }),
]);
export type StepState = z.infer<typeof stepStateSchema>;
