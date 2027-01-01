import { z } from 'zod';

export type EvaluationCase = z.infer<typeof evaluationCaseSchema>;

const textSchema = z
  .string()
  .regex(/\S/u, 'a text is expected, and it is blank');
const textsSchema = z.array(textSchema).min(1);
const stepSchema = z.union([
  z.enum(['setup', 'opening']),
  z.strictObject({ choose: z.int().min(0) }),
]);
const repliesSchema = z
  .array(
    z.strictObject({
      calls: z
        .array(
          z.strictObject({
            name: textSchema,
            input: z.record(z.string(), z.unknown()),
          }),
        )
        .min(1),
    }),
  )
  .min(1);
/** The step that an expectation reads: a measured one, counted from 1, or each of them. */
const after = z.union([z.literal('each'), z.int().min(1)]).optional();

const expectationSchema = z.discriminatedUnion('target', [
  z.strictObject({
    target: z.literal('prompt'),
    operator: z.literal('equals'),
    value: textSchema,
  }),
  z.discriminatedUnion('operator', [
    z.strictObject({
      target: z.literal('passage'),
      operator: z.literal('equals'),
      value: textSchema,
      after,
    }),
    z.strictObject({
      target: z.literal('passage'),
      operator: z.enum(['contains', 'omits']),
      value: textsSchema,
      after,
    }),
  ]),
  z.strictObject({
    target: z.literal('options'),
    operator: z.enum(['atLeast', 'atMost']),
    value: z.int().min(0),
    after,
  }),
  z.strictObject({
    target: z.literal('story'),
    operator: z.literal('is'),
    value: z.enum(['open', 'ended']),
    after,
  }),
  z.strictObject({
    target: z.literal('library'),
    operator: z.enum(['unchanged', 'noneAdded']),
    after,
  }),
  z.discriminatedUnion('operator', [
    z.strictObject({
      target: z.literal('document'),
      path: textSchema,
      operator: z.enum(['exists', 'absent']),
      after,
    }),
    z.strictObject({
      target: z.literal('document'),
      path: textSchema,
      operator: z.enum(['contains', 'omits']),
      value: textsSchema,
      after,
    }),
  ]),
  z.strictObject({
    target: z.literal('documents'),
    operator: z.enum(['someContains', 'noneContains']),
    value: textsSchema,
    after,
  }),
]);

/** `case.json` (EVL-2 to EVL-4, EVL-40). */
export const evaluationCaseSchema = z.strictObject({
  origin: textSchema,
  why: textSchema,
  set: z.enum(['regression', 'progress']),
  heldOut: z.boolean(),
  profile: textSchema,
  prompt: textSchema,
  atHand: z.array(textSchema).default([]),
  history: z
    .array(z.strictObject({ step: stepSchema, replies: repliesSchema }))
    .default([]),
  steps: z.array(stepSchema).min(1),
  expect: z.array(expectationSchema).min(1),
});

/** `answers/meets.json`: the replies of each measured step (EVL-40). */
export const answerSchema = z.array(repliesSchema);
