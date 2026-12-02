import {
  inferenceRoute,
  type InferenceRouteDescriptor,
} from './route.js';

export type RecipeKind = 'direct' | 'read';

export type MetricVectorV1 = {
  readonly requests: string;
  readonly input_tokens: string;
  readonly generated_tokens: string;
  readonly microusd: string;
  readonly background_jobs: string;
};

export type EffectiveUsageLimits = {
  readonly maxInputTokensPerRequest: number;
  readonly maxSerializedBytesPerRequest: number;
  readonly maxGeneratedTokensPerRequest: number;
  readonly maxReasoningTokensPerRequest: number;
  readonly maxInputTokensPerOperation: number;
  readonly maxGeneratedTokensPerOperation: number;
  readonly maxModelRoundsPerOperation: number;
  readonly maxReadsPerOperation: number;
  readonly maxRetainedReadBytes: number;
  readonly maxMicrousdPerOperation: string;
  readonly maxInFlightDispatches: number;
  readonly maxBackgroundJobsPerWindow: number;
};

export type EffectiveBoundsResult =
  | { readonly kind: 'allowed' }
  | { readonly kind: 'denied'; readonly code: string };

const ROUTE_WIRE_BYTES = 32_768;
const REASONING_CEILING = 0;
const READ_RETAINED_BYTES = 8192;

function ceilingDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

function perRoundMicrousd(route: InferenceRouteDescriptor): bigint {
  const million = 1_000_000n;
  const inputTokens = BigInt(route.maxInputTokens);
  const outputTokens = BigInt(route.maxOutputTokens);
  const promptRate = BigInt(route.priceCeilingsMicrousdPerMillion.prompt);
  const outputRate = BigInt(route.priceCeilingsMicrousdPerMillion.output);
  return ceilingDiv(
    inputTokens * promptRate + outputTokens * outputRate,
    million,
  );
}

function decimalString(value: bigint): string {
  return value.toString(10);
}

function parseDecimalMicrousd(value: string): bigint | null {
  if (!/^(?:0|[1-9]\d{0,14})$/.test(value)) {
    return null;
  }
  return BigInt(value);
}

function parsePositiveDecimal(value: string): bigint | null {
  if (!/^[1-9]\d{0,17}$/.test(value)) {
    return null;
  }
  return BigInt(value);
}

export function envelopeForRecipe(kind: RecipeKind): MetricVectorV1 {
  const route = inferenceRoute;
  const rounds = kind === 'direct' ? 1 : 2;
  const perRoundInput = BigInt(route.maxInputTokens);
  const perRoundOutput = BigInt(route.maxOutputTokens);
  const perRoundMoney = perRoundMicrousd(route);

  const inputTotal = perRoundInput * BigInt(rounds);
  const outputTotal = perRoundOutput * BigInt(rounds);
  const moneyTotal = perRoundMoney * BigInt(rounds);

  return {
    requests: decimalString(BigInt(rounds)),
    input_tokens: decimalString(inputTotal),
    generated_tokens: decimalString(outputTotal),
    microusd: decimalString(moneyTotal),
    background_jobs: '0',
  };
}

export function checkEffectiveBounds(
  envelope: MetricVectorV1,
  limits: EffectiveUsageLimits,
): EffectiveBoundsResult {
  const requests = parsePositiveDecimal(envelope.requests);
  const inputTokens = parsePositiveDecimal(envelope.input_tokens);
  const generatedTokens = parsePositiveDecimal(envelope.generated_tokens);
  const envelopeMicrousd = parseDecimalMicrousd(envelope.microusd);
  const backgroundJobs = parseDecimalMicrousd(envelope.background_jobs);

  if (
    requests === null ||
    inputTokens === null ||
    generatedTokens === null ||
    envelopeMicrousd === null ||
    backgroundJobs === null
  ) {
    return { kind: 'denied', code: 'invalid-envelope' };
  }

  if (backgroundJobs !== 0n) {
    return { kind: 'denied', code: 'invalid-envelope' };
  }

  const limitMicrousd = parseDecimalMicrousd(limits.maxMicrousdPerOperation);
  if (limitMicrousd === null) {
    return { kind: 'denied', code: 'invalid-limits' };
  }

  const route = inferenceRoute;
  const perRequestInput = BigInt(route.maxInputTokens);
  const perRequestGenerated = BigInt(route.maxOutputTokens);

  const requiredReads = requests === 2n ? 1 : 0;
  const requiredRetainedReadBytes = requests === 2n ? READ_RETAINED_BYTES : 0;

  if (limits.maxReasoningTokensPerRequest < REASONING_CEILING) {
    return { kind: 'denied', code: 'insufficient-reasoning-limit' };
  }

  if (limits.maxInputTokensPerRequest < Number(perRequestInput)) {
    return { kind: 'denied', code: 'insufficient-input-per-request' };
  }
  if (limits.maxGeneratedTokensPerRequest < Number(perRequestGenerated)) {
    return { kind: 'denied', code: 'insufficient-generated-per-request' };
  }
  if (limits.maxInputTokensPerOperation < Number(inputTokens)) {
    return { kind: 'denied', code: 'insufficient-input-per-operation' };
  }
  if (limits.maxGeneratedTokensPerOperation < Number(generatedTokens)) {
    return { kind: 'denied', code: 'insufficient-generated-per-operation' };
  }
  if (limits.maxModelRoundsPerOperation < Number(requests)) {
    return { kind: 'denied', code: 'insufficient-model-rounds' };
  }
  if (limits.maxReadsPerOperation < requiredReads) {
    return { kind: 'denied', code: 'insufficient-reads' };
  }
  if (limits.maxRetainedReadBytes < requiredRetainedReadBytes) {
    return { kind: 'denied', code: 'insufficient-retained-read-bytes' };
  }
  if (limitMicrousd < envelopeMicrousd) {
    return { kind: 'denied', code: 'insufficient-microusd' };
  }
  if (limits.maxInFlightDispatches < 1) {
    return { kind: 'denied', code: 'insufficient-in-flight-dispatches' };
  }
  if (limits.maxBackgroundJobsPerWindow < Number(backgroundJobs)) {
    return { kind: 'denied', code: 'insufficient-background-jobs' };
  }

  const effectiveSerializedCap = Math.min(
    limits.maxSerializedBytesPerRequest,
    ROUTE_WIRE_BYTES,
  );
  if (effectiveSerializedCap < ROUTE_WIRE_BYTES) {
    return { kind: 'denied', code: 'insufficient-serialized-bytes' };
  }

  return { kind: 'allowed' };
}