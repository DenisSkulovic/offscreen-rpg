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

/** The settings of one model (MOD-142, MOD-143, MOD-179, MOD-180). */
export const modelSettingsSchema = z.object({
  /** The billing supplier of the model's transport (MOD-181). */
  supplier: z.string().min(1).max(256),
  /** The host the requests are pinned to (MOD-40). */
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  // The text is what a request is sent to, so both it and the path read from it end there.
  endpoint: z
    .url({ protocol: /^https?$/ })
    .endsWith(SEND_PATH)
    .refine(hasSendPath),
  unitPrices,
  maxOutputTokensPerStep: z.int().positive(),
  /** The most input tokens that the host accepts; without it the wire's bytes bound the input (MOD-183). */
  maxInputTokensPerStep: z.int().positive().optional(),
});

/** An address whose host, query or fragment ends in the words has another path (MOD-143). */
function hasSendPath(endpoint: string): boolean {
  return URL.parse(endpoint)?.pathname.endsWith(SEND_PATH) === true;
}
