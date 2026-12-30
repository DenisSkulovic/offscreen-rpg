import { z } from 'zod';

/** SP-213: what a passage's illustration offers or shows; absent when the story's mode has no generator. */
export const illustrationSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.enum(['none', 'failed']) }),
  z.strictObject({ state: z.literal('pending') }),
  z.strictObject({
    state: z.literal('shown'),
    width: z.int().min(1),
    height: z.int().min(1),
  }),
]);
export type Illustration = z.infer<typeof illustrationSchema>;
