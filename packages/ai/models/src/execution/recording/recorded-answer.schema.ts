import { z } from 'zod';

export type RecordedAnswer = Readonly<z.infer<typeof recordedAnswerSchema>>;

/** One whole answer of a step as plain data: what came back, and nothing of how it was asked (MOD-202, MOD-209). */
export const recordedAnswerSchema = z.strictObject({
  format: z.literal(1),
  requestSha256: z.string().regex(/^[0-9a-f]{64}$/),
  supplier: z.enum(['openrouter', 'scripted']),
  effectId: z.string().min(1).optional(),
  body: z.string(),
});
