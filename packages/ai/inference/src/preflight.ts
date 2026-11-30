import { z } from 'zod';

import {
  hashRouteDescriptor,
  inferenceRoute,
  inferenceRouteHash,
  type InferenceRouteDescriptor,
} from './route.js';

const supportedFlagsSchema = z.strictObject({
  tools: z.literal(true),
  tool_choice: z.literal(true),
  structured_outputs: z.literal(true),
  response_format: z.literal(true),
  max_tokens: z.literal(true),
  implicit_cache: z.literal(true),
});

const priceMicrousdPerMillionSchema = z.strictObject({
  prompt: z.number().int().nonnegative(),
  output: z.number().int().nonnegative(),
  cacheRead: z.number().int().nonnegative(),
});

const catalogSchema = z.strictObject({
  rowName: z.literal('OpenAI | openai/gpt-4o-mini'),
  model: z.literal('openai/gpt-4o-mini'),
  baseProvider: z.literal('openai'),
  supported: supportedFlagsSchema,
  maxInputTokens: z.number().int().positive(),
  maxOutputTokens: z.number().int().positive(),
  priceMicrousdPerMillion: priceMicrousdPerMillionSchema,
  cacheWriteSurchargeMicrousdPerMillion: z.null(),
  requestFeeMicrousd: z.literal(0),
});

const eligibilitySchema = z.strictObject({
  publicEligibleRowCount: z.literal(1),
  additionalPrivateEligibleVariantKnownAbsent: z.literal(true),
});

const accountSchema = z.strictObject({
  zdrEnforced: z.literal(true),
  zdrSafetyRetentionException: z.literal(false),
  promptLogging: z.literal(false),
  responseCache: z.literal(false),
  byok: z.literal(false),
  extraServices: z.literal(false),
  autoTopUp: z.literal(false),
  isolatedCredential: z.literal(true),
  externalCreditGuard: z.literal(true),
});

const observedIdentitySchema = z.strictObject({
  routeId: z.literal('openrouter:gpt-4o-mini-openai-e1'),
  routeRevision: z.literal('if-text-e1.v1'),
  priceVersion: z.literal('openrouter-4o-mini-e1.v1'),
  model: z.literal('openai/gpt-4o-mini'),
  baseProvider: z.literal('openai'),
  returnedModel: z.literal('openai/gpt-4o-mini'),
  returnedProvider: z.literal('OpenAI'),
  issuer: z.literal('openrouter:production'),
});

export const routeObservationSchema = z.strictObject({
  routeHash: z.string().regex(/^[a-f0-9]{64}$/),
  effectiveAtMs: z.number().int().nonnegative(),
  expiresAtMs: z.number().int().positive(),
  catalog: catalogSchema,
  eligibility: eligibilitySchema,
  account: accountSchema,
  observedIdentity: observedIdentitySchema,
  requiresExactPhysicalEndpoint: z.boolean().optional(),
  uptimePercent: z.number().optional(),
});

export type RouteObservation = z.infer<typeof routeObservationSchema>;

export type PreflightValidationResult =
  | {
      readonly kind: 'allowed';
      readonly semanticObservationBytes: Uint8Array;
    }
  | {
      readonly kind: 'refused';
      readonly code: string;
      readonly semanticObservationBytes: Uint8Array | null;
    };

type SemanticObservation = {
  readonly routeHash: string;
  readonly effectiveAtMs: number;
  readonly expiresAtMs: number;
  readonly catalog: RouteObservation['catalog'];
  readonly eligibility: RouteObservation['eligibility'];
  readonly account: RouteObservation['account'];
  readonly observedIdentity: RouteObservation['observedIdentity'];
};

function canonicalObservationJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalObservationJson(entry)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalObservationJson(record[key])}`)
    .join(',')}}`;
}

function semanticObservationBytes(observation: SemanticObservation): Uint8Array {
  return new TextEncoder().encode(canonicalObservationJson(observation));
}

function observationWithinRoute(
  route: InferenceRouteDescriptor,
  observation: RouteObservation,
): string | null {
  if (observation.routeHash !== inferenceRouteHash) {
    return 'route-hash-mismatch';
  }

  const identity = observation.observedIdentity;
  if (
    identity.routeId !== route.routeId ||
    identity.routeRevision !== route.routeRevision ||
    identity.priceVersion !== route.priceVersion ||
    identity.model !== route.model ||
    identity.baseProvider !== route.baseProvider ||
    identity.returnedModel !== route.returnedModel ||
    identity.returnedProvider !== route.returnedProvider ||
    identity.issuer !== route.issuer
  ) {
    return 'identity-mismatch';
  }

  if (hashRouteDescriptor(route) !== observation.routeHash) {
    return 'route-hash-mismatch';
  }

  const { catalog } = observation;
  if (catalog.model !== route.model || catalog.baseProvider !== route.baseProvider) {
    return 'catalog-identity-mismatch';
  }

  const ceilings = route.priceCeilingsMicrousdPerMillion;
  if (
    catalog.priceMicrousdPerMillion.prompt > ceilings.prompt ||
    catalog.priceMicrousdPerMillion.output > ceilings.output ||
    catalog.priceMicrousdPerMillion.cacheRead > ceilings.cacheRead
  ) {
    return 'price-above-ceiling';
  }

  if (catalog.cacheWriteSurchargeMicrousdPerMillion !== route.cacheWriteSurchargeMicrousdPerMillion) {
    return 'unexpected-cache-write-surcharge';
  }

  if (catalog.requestFeeMicrousd !== route.requestFeeMicrousd) {
    return 'unexpected-request-fee';
  }

  if (
    catalog.maxInputTokens < route.maxInputTokens ||
    catalog.maxOutputTokens < route.maxOutputTokens
  ) {
    return 'insufficient-advertised-capacity';
  }

  return null;
}

export function validateRouteObservation(
  route: InferenceRouteDescriptor,
  observed: unknown,
  nowMs: number,
): PreflightValidationResult {
  const parsed = routeObservationSchema.safeParse(observed);
  if (!parsed.success) {
    return {
      kind: 'refused',
      code: 'invalid-observation',
      semanticObservationBytes: null,
    };
  }

  const observation = parsed.data;

  if (observation.requiresExactPhysicalEndpoint) {
    return {
      kind: 'refused',
      code: 'exact-physical-endpoint-required',
      semanticObservationBytes: null,
    };
  }

  if (
    !Number.isSafeInteger(nowMs) ||
    nowMs < observation.effectiveAtMs ||
    nowMs >= observation.expiresAtMs
  ) {
    return {
      kind: 'refused',
      code: 'observation-not-effective',
      semanticObservationBytes: null,
    };
  }

  const routeMismatch = observationWithinRoute(route, observation);
  if (routeMismatch !== null) {
    return {
      kind: 'refused',
      code: routeMismatch,
      semanticObservationBytes: null,
    };
  }

  const semantic: SemanticObservation = {
    routeHash: observation.routeHash,
    effectiveAtMs: observation.effectiveAtMs,
    expiresAtMs: observation.expiresAtMs,
    catalog: observation.catalog,
    eligibility: observation.eligibility,
    account: observation.account,
    observedIdentity: observation.observedIdentity,
  };

  return {
    kind: 'allowed',
    semanticObservationBytes: semanticObservationBytes(semantic),
  };
}