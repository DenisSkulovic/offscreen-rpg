import { z } from 'zod';

/** SP-425: what a server of C2 says of a passage without offers; nothing is shown of it. */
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
