import type {
  UsageErrorCode,
  ProviderObservation,
  Result,
  StoredResult,
} from '../contracts.js';
import { sha256CanonicalJson } from '../encoding.js';
import { validateDeliveredResult } from './observation-validation.js';

export type SettlementReceiptV1 = Readonly<{
  schemaVersion: 1;
  observationDigest: string;
  transport: 'completion' | 'lookup';
  wireHash: string;
  observationKind: ProviderObservation['kind'];
  dispatchHash: string;
  factsDigest: string | null;
  resultHash: string | null;
  failureCode: string | null;
}>;

export function parseSettlementReceiptV1(value: unknown): SettlementReceiptV1 | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const row = value as Record<string, unknown>;
  if (
    row.schemaVersion !== 1 ||
    typeof row.observationDigest !== 'string' ||
    (row.transport !== 'completion' && row.transport !== 'lookup') ||
    typeof row.wireHash !== 'string' ||
    typeof row.dispatchHash !== 'string' ||
    (row.factsDigest !== null && typeof row.factsDigest !== 'string') ||
    (row.resultHash !== null && typeof row.resultHash !== 'string') ||
    (row.failureCode !== null && typeof row.failureCode !== 'string')
  ) {
    return null;
  }
  const kind = row.observationKind;
  if (kind !== 'known-valid' && kind !== 'known-invalid' && kind !== 'unknown') {
    return null;
  }
  return Object.freeze({
    schemaVersion: 1,
    observationDigest: row.observationDigest,
    transport: row.transport,
    wireHash: row.wireHash,
    observationKind: kind,
    dispatchHash: row.dispatchHash,
    factsDigest:
      row.factsDigest === null ? null : (row.factsDigest as string),
    resultHash: row.resultHash === null ? null : (row.resultHash as string),
    failureCode:
      row.failureCode === null ? null : (row.failureCode as string),
  });
}

export function storedResultColumnsConsistent(input: {
  storedOutcome: 'delivered' | 'failed-known-usage';
  receiptResultHash: string | null;
  attemptResultHash: string | null;
  attemptResult: unknown;
}): boolean {
  if (input.storedOutcome === 'delivered') {
    if (
      input.receiptResultHash === null ||
      input.attemptResultHash === null ||
      input.attemptResult === null
    ) {
      return false;
    }
    try {
      return (
        input.receiptResultHash === input.attemptResultHash &&
        input.receiptResultHash === sha256CanonicalJson(input.attemptResult)
      );
    } catch {
      return false;
    }
  }
  if (
    input.receiptResultHash !== null ||
    input.attemptResultHash !== null ||
    input.attemptResult !== null
  ) {
    return false;
  }
  return true;
}

export function settledReplayIdentityMatches(input: {
  storedReceipt: SettlementReceiptV1;
  receiptHash: string;
  storedReceiptBlob: unknown;
  observationDigest: string;
  evidenceTransport: 'completion' | 'lookup';
  evidenceWireHash: string;
  dispatchHash: string;
  factsDigest: string;
}): boolean {
  if (input.storedReceipt.schemaVersion !== 1) {
    return false;
  }
  try {
    if (sha256CanonicalJson(input.storedReceiptBlob) !== input.receiptHash) {
      return false;
    }
  } catch {
    return false;
  }
  if (input.storedReceipt.observationDigest !== input.observationDigest) {
    return false;
  }
  if (input.storedReceipt.transport !== input.evidenceTransport) {
    return false;
  }
  if (input.storedReceipt.wireHash !== input.evidenceWireHash) {
    return false;
  }
  if (input.storedReceipt.dispatchHash !== input.dispatchHash) {
    return false;
  }
  if (input.storedReceipt.factsDigest !== input.factsDigest) {
    return false;
  }
  return true;
}

export type SettledReplayDecision =
  | Readonly<{ action: 'replay' }>
  | Readonly<{ action: 'conflict' }>
  | Readonly<{ action: 'invalid-receipt' }>;

export function decideSettledReplay(input: {
  identityMatches: boolean;
  storedOutcome: 'delivered' | 'failed-known-usage';
  evidenceTransport: 'completion' | 'lookup';
}): SettledReplayDecision {
  if (!input.identityMatches) {
    return { action: 'conflict' };
  }
  if (
    input.evidenceTransport === 'lookup' &&
    input.storedOutcome === 'delivered'
  ) {
    return { action: 'invalid-receipt' };
  }
  return { action: 'replay' };
}

export function settledReplayReturnsStoredFailure(input: {
  storedOutcome: 'delivered' | 'failed-known-usage';
  observationKind: ProviderObservation['kind'];
  identityMatches: boolean;
}): boolean {
  const decision = decideSettledReplay({
    identityMatches: input.identityMatches,
    storedOutcome: input.storedOutcome,
    evidenceTransport: 'completion',
  });
  return (
    decision.action === 'replay' &&
    input.storedOutcome === 'failed-known-usage' &&
    input.observationKind === 'known-valid'
  );
}

export type TerminalCommitmentAttemptLike = Readonly<{
  state: string;
  outcome: string | null;
  receipt: unknown;
  receiptHash: string | null;
  dispatchHash: string | null;
  dispatchReceipt: unknown;
  dispatchAt: Date | null;
  failureCode: string | null;
  result: unknown;
  resultHash: string | null;
}>;

function terminalRefused(code: UsageErrorCode): Result<void> {
  return { kind: 'refused', code };
}

function terminalOk(): Result<void> {
  return { kind: 'ok', value: undefined };
}

export function isTerminalSettledAttempt(attempt: {
  state: string;
  outcome: string | null;
}): boolean {
  return (
    attempt.state === 'settled' &&
    (attempt.outcome === 'delivered' || attempt.outcome === 'failed-known-usage')
  );
}

export function validateStoredTerminalCommitment(
  attempt: TerminalCommitmentAttemptLike,
): Result<void> {
  if (!isTerminalSettledAttempt(attempt)) {
    return terminalRefused('invalid-state');
  }
  const storedOutcome = attempt.outcome as 'delivered' | 'failed-known-usage';
  if (attempt.dispatchHash === null || attempt.dispatchAt === null) {
    return terminalRefused('invalid-receipt');
  }
  if (
    typeof attempt.dispatchReceipt !== 'object' ||
    attempt.dispatchReceipt === null
  ) {
    return terminalRefused('invalid-receipt');
  }
  const storedReceipt = parseSettlementReceiptV1(attempt.receipt);
  if (storedReceipt === null || attempt.receiptHash === null) {
    return terminalRefused('invalid-receipt');
  }
  try {
    if (sha256CanonicalJson(attempt.receipt) !== attempt.receiptHash) {
      return terminalRefused('invalid-receipt');
    }
  } catch {
    return terminalRefused('invalid-receipt');
  }
  if (storedReceipt.dispatchHash !== attempt.dispatchHash) {
    return terminalRefused('receipt-conflict');
  }
  if (!storedResultColumnsConsistent({
    storedOutcome,
    receiptResultHash: storedReceipt.resultHash,
    attemptResultHash: attempt.resultHash,
    attemptResult: attempt.result,
  })) {
    return terminalRefused('invalid-receipt');
  }
  if (storedOutcome === 'failed-known-usage') {
    if (storedReceipt.failureCode !== attempt.failureCode) {
      return terminalRefused('receipt-conflict');
    }
    if (storedReceipt.resultHash !== null) {
      return terminalRefused('invalid-receipt');
    }
    if (
      storedReceipt.observationKind !== 'known-invalid' &&
      storedReceipt.observationKind !== 'known-valid'
    ) {
      return terminalRefused('invalid-receipt');
    }
  }
  if (storedOutcome === 'delivered') {
    if (
      storedReceipt.observationKind !== 'known-valid' ||
      storedReceipt.failureCode !== null
    ) {
      return terminalRefused('invalid-receipt');
    }
  }
  return terminalOk();
}

export function storedDeliveredResultMatchesObservation(input: {
  storedResult: unknown;
  observation: Extract<ProviderObservation, { kind: 'known-valid' }>;
  phase: 'tool' | 'terminal';
}): boolean {
  if (
    input.storedResult === null ||
    typeof input.storedResult !== 'object'
  ) {
    return false;
  }
  if (
    !validateDeliveredResult(
      input.observation.result,
      input.phase,
      input.observation.facts,
    )
  ) {
    return false;
  }
  try {
    return (
      sha256CanonicalJson(input.storedResult) ===
      sha256CanonicalJson(input.observation.result)
    );
  } catch {
    return false;
  }
}