import { z } from 'zod';

/**
 * The `application/problem+json` body of a refusal. `certainAfter` accompanies only
 * `launch_unknown`: the time from which absence of the launch can be proven.
 */
export const problemSchema = z
  .strictObject({
    type: z.literal('about:blank'),
    title: z.string().optional(),
    status: z.int().min(400).max(599),
    code: z.string().min(1).max(64),
    certainAfter: z.iso.datetime().optional(),
  })
  .refine(
    ({ code, certainAfter }) =>
      certainAfter === undefined || code === 'launch_unknown',
    {
      error: 'certainAfter belongs to launch_unknown',
      path: ['certainAfter'],
    },
  );
export type Problem = z.infer<typeof problemSchema>;
