import { z } from 'zod';

/*
 * The browser's parse of the Story Play HTTP contract (the epic's HTTP contract and the
 * interface's shapes). Transitional: it moves to Story Play's `./schemas` entry when that
 * entry publishes the response schemas, and then these are imported from there.
 */

/** A decimal integer string: money never travels as a float. */
export const microusdSchema = z.string().regex(/^(0|[1-9]\d{0,17})$/);
export type Microusd = z.infer<typeof microusdSchema>;

export const optionSchema = z.object({
  label: z.string(),
  risk: z.string().optional(),
});

export const ACTIVITIES = [
  'orienting',
  'researching',
  'reading',
  'drafting',
  'revising',
  'submitting',
] as const;
export const FAILURE_REASONS = [
  'work_limit',
  'deadline',
  'invalid_proposal',
  'model_failure',
  'cancelled',
] as const;

export const stepStateSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('writing'), activity: z.enum(ACTIVITIES) }),
  z.object({
    state: z.literal('failed'),
    reason: z.enum(FAILURE_REASONS),
    retry: z.object({ attemptId: z.string(), maximum: microusdSchema }),
  }),
  z.object({ state: z.literal('held') }),
]);
export type StepState = z.infer<typeof stepStateSchema>;

export const passageSchema = z.object({
  number: z.int().min(1),
  title: z.string().optional(),
  text: z.string(),
  content: z.enum(['present', 'erased', 'corrupt']),
  options: z.array(optionSchema),
  chosen: z.int().min(0).optional(),
  publishedAt: z.string(),
});
export type Passage = z.infer<typeof passageSchema>;

export const passageSummarySchema = z.object({
  number: z.int().min(1),
  title: z.string().optional(),
  preview: z.string(),
  publishedAt: z.string(),
});

const blockedSchema = z.union([
  z.literal('live_writing_unavailable'),
  z.object({ code: z.literal('daily_steps_used_up'), until: z.string() }),
]);

export const storyViewSchema = z.object({
  storyId: z.string(),
  title: z.string(),
  passage: passageSchema.nullable(),
  continuation: stepStateSchema.nullable(),
  next: z
    .object({ maximum: microusdSchema, blocked: blockedSchema.optional() })
    .nullable(),
});
export type StoryView = z.infer<typeof storyViewSchema>;

export const passagePageSchema = z.object({
  items: z.array(passageSummarySchema),
  next: z.string().optional(),
});

/** The refusal's problem document: the code, and `until` or `maximum` where it has one. */
export const problemSchema = z.looseObject({
  status: z.int().min(400).max(599),
  code: z.string().min(1).max(64),
  until: z.string().optional(),
  maximum: microusdSchema.optional(),
});

/** A command's success body is only an acknowledgement; the story is read again. */
export const acknowledgementSchema = z.looseObject({});

/** A change notice names the story and nothing else (SP-100). */
export const changeNoticeSchema = z.looseObject({ storyId: z.string() });
