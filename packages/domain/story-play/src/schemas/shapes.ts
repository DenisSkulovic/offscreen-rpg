import {
  creativeSettingsInputSchema,
  STORY_LIMITS,
} from '@offscreen/stories/schemas';
import { z } from 'zod';

/** A decimal integer string: money never travels as a float. */
export const microusdSchema = z.string().regex(/^(0|[1-9]\d{0,17})$/);
export type Microusd = z.infer<typeof microusdSchema>;

export const MODES = ['live', 'scripted'] as const;
const modeSchema = z.enum(MODES);
const clientKeySchema = z.string().min(1).max(STORY_LIMITS.keyChars);

/** A prepared start's customization is Stories' creative settings, without a ceiling (SP-13). */
export const customizationSchema = creativeSettingsInputSchema.omit({
  inventionCeiling: true,
});
export type Customization = z.infer<typeof customizationSchema>;

const referenceSchema = z.uuid();

export const startInputSchema = z.strictObject({
  clientKey: clientKeySchema,
  mode: modeSchema,
  maximum: microusdSchema,
  source: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('prompt'),
      prompt: z.string().max(STORY_LIMITS.directionUnits),
      profile: z
        .strictObject({ id: z.uuid(), revision: z.int().min(1) })
        .optional(),
      references: z
        .array(referenceSchema)
        .max(STORY_LIMITS.maxReferences)
        .optional(),
      customization: customizationSchema.optional(),
    }),
    z.strictObject({
      kind: z.literal('prepared'),
      pin: z.string().min(1).max(1000),
      customization: customizationSchema.optional(),
    }),
  ]),
  inspect: z.literal(true).optional(),
});
export type StartInput = z.infer<typeof startInputSchema>;

export const chooseInputSchema = z.strictObject({
  storyId: z.uuid(),
  passage: z.int().min(1),
  option: z.int().min(0),
  maximum: microusdSchema,
});
export type ChooseInput = z.infer<typeof chooseInputSchema>;

export const retryInputSchema = z.strictObject({
  storyId: z.uuid(),
  attemptId: z.uuid(),
  maximum: microusdSchema,
});
export type RetryInput = z.infer<typeof retryInputSchema>;

export const requestIllustrationInputSchema = z.strictObject({
  storyId: z.uuid(),
  passage: z.int().min(1),
  maximum: microusdSchema,
});
export type RequestIllustrationInput = z.infer<
  typeof requestIllustrationInputSchema
>;

export const optionSchema = z.strictObject({
  label: z.string().min(1).max(120),
  risk: z.string().max(500).optional(),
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

export const FAILURE_REASONS = [
  'work_limit',
  'deadline',
  'invalid_proposal',
  'model_failure',
  'cancelled',
] as const;
export type FailureReason = (typeof FAILURE_REASONS)[number];

export const stepStateSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('writing'), activity: z.enum(ACTIVITIES) }),
  z.strictObject({
    state: z.literal('failed'),
    reason: z.enum(FAILURE_REASONS),
    retry: z.strictObject({ attemptId: z.uuid(), maximum: microusdSchema }),
  }),
  z.strictObject({ state: z.literal('held') }),
]);
export type StepState = z.infer<typeof stepStateSchema>;
