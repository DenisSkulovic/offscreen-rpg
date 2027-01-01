import { z } from 'zod';

export type ModelSettings = z.infer<typeof modelSettingsSchema>;
export type UnitPrices = ModelSettings['unitPrices'];

/** What every endpoint of a model ends with: the one path a request is sent to (MOD-143). */
export const SEND_PATH = '/chat/completions';

/** Whole micro-USD per million tokens, as a decimal string (MOD-157). */
const price = z.string().regex(/^(0|[1-9][0-9]{0,18})$/);
const unitPrices = z.object({
  inputMicrousdPerMillionTokens: price,
  outputMicrousdPerMillionTokens: price,
  /** Input read from the provider's cache; the input price when absent (MOD-164). */
  cachedInputMicrousdPerMillionTokens: price.exactOptional(),
});

/** The settings of one model (MOD-142, MOD-143, MOD-179, MOD-180, MOD-187, MOD-217). */
export const modelSettingsSchema = z.object({
  /** The billing supplier of the model's transport (MOD-181). */
  supplier: z.string().min(1).max(256),
  /** The host the requests are pinned to (MOD-40). */
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  // A request is sent to the text, so both it and the path in it end there: a host may not. Nothing
  // else stands in it that a send or a look-up of the cost record would fail on (MOD-187).
  endpoint: z
    .url({ protocol: /^https?$/ })
    .endsWith(SEND_PATH)
    .refine((text) => {
      const url = URL.parse(text);
      return (
        url?.pathname.endsWith(SEND_PATH) === true &&
        `${url.username}${url.password}${url.search}${url.hash}` === ''
      );
    }),
  unitPrices,
  maxOutputTokensPerStep: z.int().positive(),
  /** The most input tokens that the host accepts; without it the wire's bytes bound the input (MOD-183). */
  maxInputTokensPerStep: z.int().positive().optional(),
  /** For a model that reasons unless told otherwise; absent, no request mentions it (MOD-215, MOD-216). */
  reasoning: z.literal('off').exactOptional(),
});
