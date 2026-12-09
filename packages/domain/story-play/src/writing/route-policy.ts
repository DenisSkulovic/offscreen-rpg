import { z } from 'zod';
import { canonicalIntentJson, sha256Hex } from '../commands/intent.js';
import {
  WRITER_POLICY,
  WRITER_PURPOSES,
  type WriterPurpose,
} from './policy.js';

/*
 * The money and provider side of the writer admission (the turn limits are
 * `WRITER_POLICY`). Everything that selects a provider or bounds money comes from one
 * route configuration passed by the composition root; there is no default.
 */

const WRITER_POLICY_VERSION = '1.0.0';
/** The version the writer composition binds its tools at. */
const TOOL_BINDING_VERSION = '1.0.0';
const MAX_MICROUSD = 9_223_372_036_854_775_807n;
const MILLION_MICROUSD = 1_000_000n;

/** Supported live OpenRouter chat completions entrypoint for the initial route. */
export const LIVE_OPENROUTER_CHAT_ENDPOINT =
  'https://openrouter.ai/api/v1/chat/completions';

/** Native OpenRouter `provider` routing fields supported by the pinned SDK (sent on the wire). */
export const LIVE_OPENROUTER_NATIVE_ROUTING = Object.freeze({
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny' as const,
  zdr: true,
});

/**
 * Financial billing policy for the live route (validated and digested; not OpenRouter parameters).
 */
export const LIVE_ROUTE_FINANCIAL_POLICY = Object.freeze({
  text_prompt_completion_billing_only: true,
  no_request_priced_features: true,
  no_paid_plugins: true,
  no_server_tools: true,
  no_byok: true,
});

/** Canonical live-route restrictions stored in `priceDigest` (native routing plus financial policy). */
export const LIVE_ROUTE_DIGEST_RESTRICTIONS = Object.freeze({
  ...LIVE_OPENROUTER_NATIVE_ROUTING,
  ...LIVE_ROUTE_FINANCIAL_POLICY,
});

const text = z.string().refine((value) => {
  const bytes = Buffer.byteLength(value, 'utf8');
  return bytes >= 1 && bytes <= 256;
}, '1..256 UTF-8 bytes');
const amount = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,18})$/)
  .refine((value) => BigInt(value) <= MAX_MICROUSD, 'out of bigint range');
const cap = amount.refine((value) => value !== '0', 'a cap is positive');
const safePositiveInt = z
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER)
  .describe('a positive safe integer');

const routeBase = z.strictObject({
  routeId: text,
  routeVersion: text,
  providerId: text,
  modelId: text,
  issuer: text,
  billingNamespace: text,
  endpoint: text,
  priceVersion: text,
  unitPrices: z.strictObject({
    inputMicrousdPerMillionTokens: amount,
    outputMicrousdPerMillionTokens: amount,
  }),
  maxPhysicalDispatches: z.int().min(1).max(1000),
  maxOutputTokensPerStep: z.int().min(1).max(65_536),
  capMicrousd: z.strictObject({
    initialization: cap,
    opening: cap,
    continuation: cap,
  }),
});

const scriptedWriterRouteSchema = routeBase.extend({
  transport: z.literal('scripted'),
});

const liveWriterRouteSchema = routeBase
  .extend({
    transport: z.literal('live'),
    maxInputTokensPerStep: safePositiveInt,
  })
  .superRefine((route, context) => {
    if (route.endpoint !== LIVE_OPENROUTER_CHAT_ENDPOINT) {
      context.addIssue({
        code: 'custom',
        path: ['endpoint'],
        message:
          'live route endpoint must be the OpenRouter chat completions URL',
      });
    }
    if (route.providerId.length === 0) {
      context.addIssue({ code: 'custom', path: ['providerId'] });
    }
  });

export const writerRouteConfigurationSchema = z.discriminatedUnion(
  'transport',
  [scriptedWriterRouteSchema, liveWriterRouteSchema],
);
export type WriterRouteConfiguration = z.infer<
  typeof writerRouteConfigurationSchema
>;
export type ScriptedWriterRouteConfiguration = z.infer<
  typeof scriptedWriterRouteSchema
>;
export type LiveWriterRouteConfiguration = z.infer<
  typeof liveWriterRouteSchema
>;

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

type WriterPurposePolicyCommon = {
  readonly writerPolicyVersion: string;
  readonly toolBindingVersion: string;
  readonly maxSteps: number;
  /** The cap of one admitted attempt of this purpose. */
  readonly capMicrousd: string;
  /** Usage stores and compares this digest; it holds no price. */
  readonly priceDigest: string;
};

export type ScriptedWriterPurposePolicy = Omit<
  ScriptedWriterRouteConfiguration,
  'capMicrousd'
> &
  WriterPurposePolicyCommon;

export type LiveWriterPurposePolicy = Omit<
  LiveWriterRouteConfiguration,
  'capMicrousd'
> &
  WriterPurposePolicyCommon;

export type WriterPurposePolicy =
  ScriptedWriterPurposePolicy | LiveWriterPurposePolicy;

export type WriterAdmissionPolicy = Readonly<
  Record<WriterPurpose, WriterPurposePolicy>
>;

const JSON_USD_PER_MILLION = /^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/;

function microusdFromJsonUsdDecimal(jsonDecimal: string): bigint {
  const [whole = '0', frac = ''] = jsonDecimal.split('.');
  const fractional = (frac + '000000').slice(0, 6);
  return BigInt(whole) * MILLION_MICROUSD + BigInt(fractional);
}

/** Converts integer microusd-per-million-tokens to USD-per-million-tokens for OpenRouter `max_price`. */
export function microusdPerMillionTokensToUsd(
  microusdPerMillion: string,
): number {
  if (!/^(0|[1-9][0-9]{0,18})$/.test(microusdPerMillion)) {
    throw new RangeError(
      'microusd per million tokens must be a non-negative integer string',
    );
  }
  const microusd = BigInt(microusdPerMillion);
  if (microusd > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(
      'microusd per million tokens exceeds safe JSON integer range',
    );
  }
  if (microusd === 0n) {
    return 0;
  }
  const usdPerMillion = Number(microusd) / Number(MILLION_MICROUSD);
  const jsonDecimal = JSON.stringify(usdPerMillion);
  if (!JSON_USD_PER_MILLION.test(jsonDecimal)) {
    throw new RangeError(
      'microusd per million tokens has no exact JSON decimal USD-per-million representation',
    );
  }
  if (microusdFromJsonUsdDecimal(jsonDecimal) !== microusd) {
    throw new RangeError(
      'microusd per million tokens has no exact JSON decimal USD-per-million representation',
    );
  }
  return usdPerMillion;
}

/** OpenRouter provider routing for a validated live route, including derived `max_price`. */
export function openRouterProviderRouting(
  route: LiveWriterRouteConfiguration,
): Readonly<Record<string, unknown>> {
  return Object.freeze({
    only: Object.freeze([route.providerId]),
    ...LIVE_OPENROUTER_NATIVE_ROUTING,
    max_price: Object.freeze({
      prompt: microusdPerMillionTokensToUsd(
        route.unitPrices.inputMicrousdPerMillionTokens,
      ),
      completion: microusdPerMillionTokensToUsd(
        route.unitPrices.outputMicrousdPerMillionTokens,
      ),
      request: 0,
    }),
  });
}

function scriptedPriceDigest(route: ScriptedWriterRouteConfiguration): string {
  const { capMicrousd: _caps, transport: _transport, ...selected } = route;
  return sha256Hex(
    canonicalIntentJson({
      routeId: selected.routeId,
      routeVersion: selected.routeVersion,
      providerId: selected.providerId,
      modelId: selected.modelId,
      priceVersion: selected.priceVersion,
      unitPrices: selected.unitPrices,
    }),
  );
}

function livePriceDigest(route: LiveWriterRouteConfiguration): string {
  return sha256Hex(
    canonicalIntentJson({
      transport: route.transport,
      routeId: route.routeId,
      routeVersion: route.routeVersion,
      providerId: route.providerId,
      modelId: route.modelId,
      issuer: route.issuer,
      billingNamespace: route.billingNamespace,
      endpoint: route.endpoint,
      priceVersion: route.priceVersion,
      unitPrices: route.unitPrices,
      maxInputTokensPerStep: route.maxInputTokensPerStep,
      maxOutputTokensPerStep: route.maxOutputTokensPerStep,
      maxPhysicalDispatches: route.maxPhysicalDispatches,
      capMicrousd: route.capMicrousd,
      routingRestrictions: LIVE_ROUTE_DIGEST_RESTRICTIONS,
    }),
  );
}

/** Upper bound of input tokens reserved for a step quote under the validated route. */
export function quoteInputTokenCeiling(
  policy: WriterPurposePolicy,
  wireBytes: number,
): bigint {
  if (policy.transport === 'live') {
    return BigInt(policy.maxInputTokensPerStep);
  }
  return BigInt(wireBytes);
}

function priceDigestOf(route: WriterRouteConfiguration): string {
  return route.transport === 'scripted'
    ? scriptedPriceDigest(route)
    : livePriceDigest(route);
}

/** Throws on an invalid route configuration. */
export function writerAdmissionPolicy(
  route: WriterRouteConfiguration,
): WriterAdmissionPolicy {
  const parsed = writerRouteConfigurationSchema.parse(route);
  const { capMicrousd, ...selected } = parsed;
  if (parsed.transport === 'live') {
    openRouterProviderRouting(parsed);
  }
  const priceDigest = priceDigestOf(parsed);
  Object.freeze(selected.unitPrices);
  return Object.freeze(
    Object.fromEntries(
      WRITER_PURPOSES.map((purpose) => [
        purpose,
        Object.freeze({
          ...selected,
          writerPolicyVersion: WRITER_POLICY_VERSION,
          toolBindingVersion: TOOL_BINDING_VERSION,
          maxSteps: WRITER_POLICY.limits.maxSteps,
          capMicrousd: capMicrousd[purpose],
          priceDigest,
        }),
      ]),
    ) as WriterAdmissionPolicy,
  );
}
