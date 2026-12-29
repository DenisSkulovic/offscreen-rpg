import { modelSettingsSchema } from '@offscreen/models/schemas';
import { z } from 'zod';

const amount = z.string().regex(/^(0|[1-9][0-9]{0,18})$/);
const route = modelSettingsSchema.extend({
  capMicrousd: z.object({
    setup: amount,
    opening: amount,
    continuation: amount,
    // Without it, the mode offers no picture (SP-211).
    illustration: amount.optional(),
  }),
});

/** The deployment's writer routes by mode (`WRITER_ROUTES`); at least one (SP-341). */
export const writerRoutesSchema = z
  .object({ live: route.optional(), scripted: route.optional() })
  .refine(
    (routes) => routes.live !== undefined || routes.scripted !== undefined,
  );
export type WriterRoute = z.infer<typeof route>;
export type WriterRoutes = z.infer<typeof writerRoutesSchema>;
