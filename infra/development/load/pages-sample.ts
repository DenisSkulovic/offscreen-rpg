// What the probe inside the measured process answers the driver (DEV-95).
import { z } from 'zod';

export const processSampleSchema = z.object({
  /** The most since the last `reset`. */
  rssMb: z.number(),
  /** The most requests that waited for a database connection at once, since the last `reset`. */
  waitingMost: z.number(),
  /** In what share of the looks since then any waited. */
  waitingShare: z.number(),
  /** Since the last `reset`. */
  loopP99Ms: z.number(),
  loopMaxMs: z.number(),
});

export type ProcessSample = z.output<typeof processSampleSchema>;
