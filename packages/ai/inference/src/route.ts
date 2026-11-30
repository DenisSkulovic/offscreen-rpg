import { createHash } from 'node:crypto';
import { z } from 'zod';

const inferenceRouteSchema = z.object({
  routeId: z.literal('openrouter:gpt-4o-mini-openai-e1'),
  routeRevision: z.literal('if-text-e1.v1'),
  priceVersion: z.literal('openrouter-4o-mini-e1.v1'),
  origin: z.literal('https://openrouter.ai/api/v1/chat/completions'),
  model: z.literal('openai/gpt-4o-mini'),
  baseProvider: z.literal('openai'),
  returnedModel: z.literal('openai/gpt-4o-mini'),
  returnedProvider: z.literal('OpenAI'),
  issuer: z.literal('openrouter:production'),
  priceCeilingsMicrousdPerMillion: z.object({
    prompt: z.literal(150_000),
    output: z.literal(600_000),
    cacheRead: z.literal(75_000),
  }),
  cacheWriteSurchargeMicrousdPerMillion: z.null(),
  requestFeeMicrousd: z.literal(0),
  maxInputTokens: z.literal(128_000),
  maxOutputTokens: z.literal(1024),
  maxWireUtf8Bytes: z.literal(32_768),
  stream: z.literal(false),
});

export type InferenceRouteDescriptor = z.infer<typeof inferenceRouteSchema>;

function canonicalRouteJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalRouteJson(entry)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalRouteJson(record[key])}`)
    .join(',')}}`;
}

export function hashRouteDescriptor(route: InferenceRouteDescriptor): string {
  return createHash('sha256')
    .update(canonicalRouteJson(route), 'utf8')
    .digest('hex');
}

function deepFreeze<T extends object>(value: T): T {
  for (const child of Object.values(value)) {
    if (child !== null && typeof child === 'object') {
      deepFreeze(child as object);
    }
  }
  return Object.freeze(value);
}

const routeBody = inferenceRouteSchema.parse({
  routeId: 'openrouter:gpt-4o-mini-openai-e1',
  routeRevision: 'if-text-e1.v1',
  priceVersion: 'openrouter-4o-mini-e1.v1',
  origin: 'https://openrouter.ai/api/v1/chat/completions',
  model: 'openai/gpt-4o-mini',
  baseProvider: 'openai',
  returnedModel: 'openai/gpt-4o-mini',
  returnedProvider: 'OpenAI',
  issuer: 'openrouter:production',
  priceCeilingsMicrousdPerMillion: {
    prompt: 150_000,
    output: 600_000,
    cacheRead: 75_000,
  },
  cacheWriteSurchargeMicrousdPerMillion: null,
  requestFeeMicrousd: 0,
  maxInputTokens: 128_000,
  maxOutputTokens: 1024,
  maxWireUtf8Bytes: 32_768,
  stream: false,
});

export const inferenceRoute = deepFreeze(routeBody);
export const inferenceRouteHash = hashRouteDescriptor(inferenceRoute);
