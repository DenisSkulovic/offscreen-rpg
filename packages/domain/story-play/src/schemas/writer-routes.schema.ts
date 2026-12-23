import { z } from 'zod';

const amount = z.string().regex(/^(0|[1-9][0-9]{0,18})$/);
const route = z.object({
  /** The billing supplier of the mode's transport; the Worker refuses a route that disagrees (SP-203). */
  supplier: z.string().min(1).max(256),
  /** The execution host the request is pinned to. */
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  endpoint: z.string().min(1),
  unitPrices: z.object({
    inputMicrousdPerMillionTokens: amount,
    outputMicrousdPerMillionTokens: amount,
    /** Input read from the provider's cache; the input price when absent. */
    cachedInputMicrousdPerMillionTokens: amount.exactOptional(),
  }),
  maxOutputTokensPerStep: z.int().positive(),
  /** Live routes bound the input; a scripted route is charged for its wire bytes. */
  maxInputTokensPerStep: z.int().positive().optional(),
  capMicrousd: z.object({ opening: amount, continuation: amount }),
});

/** The deployment's writer routes by mode (`WRITER_ROUTES`); at least one. */
export const writerRoutesSchema = z
  .object({ live: route.optional(), scripted: route.optional() })
  .refine(
    (routes) => routes.live !== undefined || routes.scripted !== undefined,
  );
export type WriterRoute = z.infer<typeof route>;
export type WriterRoutes = z.infer<typeof writerRoutesSchema>;
