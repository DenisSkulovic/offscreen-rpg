import { z } from 'zod';
import {
  liveWriterRouteSchema,
  scriptedWriterRouteSchema,
} from '../writing/route-policy.js';

/** Host map of trusted writer routes keyed by Usage lane transport. */
export const writerRoutesConfigurationSchema = z
  .strictObject({
    live: liveWriterRouteSchema.optional(),
    scripted: scriptedWriterRouteSchema.optional(),
  })
  .refine(
    (routes) => routes.live !== undefined || routes.scripted !== undefined,
    { message: 'at least one writer route is required' },
  );
export type WriterRoutesConfiguration = z.infer<
  typeof writerRoutesConfigurationSchema
>;
