import { createHash } from 'node:crypto';

import type { createUsageService } from '@offscreen/usage';

import { canonicalJson } from '../requests/canonical-json.js';
import type { ProviderObservation } from '../providers/openrouter/normalize.js';

type UsageCustodyRuntime = ReturnType<typeof createUsageService>;

export type RuntimeCustody = Pick<
  UsageCustodyRuntime,
  | 'resolveInvocation'
  | 'reserveAttempt'
  | 'authorizeDispatch'
  | 'consumePermit'
  | 'finishAttempt'
>;

export type FinishAttemptResult = Awaited<
  ReturnType<RuntimeCustody['finishAttempt']>
>;
export type ReserveAttemptResult = Awaited<
  ReturnType<RuntimeCustody['reserveAttempt']>
>;
export type ResolvedInvocationResult = Awaited<
  ReturnType<RuntimeCustody['resolveInvocation']>
>;

export type ResolvedInvocation = Extract<
  ResolvedInvocationResult,
  { kind: 'ok' }
>['value'];

export type DeliveredStoredResult = Extract<
  Extract<FinishAttemptResult, { kind: 'ok' }>['value'],
  { outcome: 'delivered' }
>['result'];

export type GuardModelResult<T> =
  | Readonly<{ kind: 'ok'; value: T }>
  | Readonly<{ kind: 'refused'; code: string }>;

export type ObservationTransport = 'completion' | 'lookup';

export type ObservationDigestInput = Readonly<{
  observation: ProviderObservation;
  attemptId: string;
  wireHash: string;
  transport: ObservationTransport;
}>;

function refused<T = never>(code: string): GuardModelResult<T> {
  return { kind: 'refused', code };
}

function ok<T>(value: T): GuardModelResult<T> {
  return { kind: 'ok', value };
}

function custodyRefusalCode(
  result: Readonly<{ kind: 'refused' | 'unknown'; code: string }>,
): string {
  return result.code;
}

/** Only a custody-delivered StoredResult is a successful guarded model result. */
export function guardStoredResultFromFinishAttempt(
  result: FinishAttemptResult,
): GuardModelResult<DeliveredStoredResult> {
  if (result.kind !== 'ok') {
    return refused(custodyRefusalCode(result));
  }
  if (result.value.outcome !== 'delivered') {
    return refused(result.value.code);
  }
  return ok(result.value.result);
}

/**
 * SR-L01: a fresh reservation is pre-settlement — model content is not available
 * from the reservation receipt alone.
 */
export function guardStoredResultFromReserveAttempt(
  result: ReserveAttemptResult,
): GuardModelResult<DeliveredStoredResult> {
  if (result.kind !== 'ok') {
    return refused(custodyRefusalCode(result));
  }
  const outcome = result.value;
  if (outcome.kind === 'reserved') {
    return refused('not-terminal');
  }
  if (outcome.outcome === 'delivered') {
    return ok(outcome.result);
  }
  return refused(outcome.code);
}

/** Required invocation facts must be present before reserve or transport effects. */
export function guardResolvedInvocationFacts(
  result: ResolvedInvocationResult,
): GuardModelResult<ResolvedInvocation> {
  if (result.kind !== 'ok') {
    return refused(custodyRefusalCode(result));
  }
  const invocation = result.value;
  if (
    invocation.operationId.length === 0 ||
    invocation.sourceDigest.length === 0 ||
    invocation.recipeId.length === 0 ||
    !Number.isSafeInteger(invocation.deadlineMs) ||
    !Number.isSafeInteger(invocation.dbNowMs) ||
    !Number.isSafeInteger(invocation.revision) ||
    !Number.isSafeInteger(invocation.byteLimit) ||
    (invocation.phase !== 'tool' && invocation.phase !== 'terminal')
  ) {
    return refused('invalid-state');
  }
  return ok(invocation);
}

/** Canonical observation digest; excludes any observationDigest field on input. */
export function computeObservationDigest(input: ObservationDigestInput): string {
  const { observation, attemptId, wireHash, transport } = input;
  const canonical = canonicalJson({
    observation,
    attemptId,
    wireHash,
    transport,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}