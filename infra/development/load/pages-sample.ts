// What the probe inside the measured process answers the driver (DEV-95).
import { z } from 'zod';

export const processSampleSchema = z.object({
  rssMb: z.number(),
  /** Requests that wait for a database connection now. */
  waiting: z.number(),
  /** Since the last `reset`. */
  loopP99Ms: z.number(),
  loopMaxMs: z.number(),
});

export type ProcessSample = z.output<typeof processSampleSchema>;
