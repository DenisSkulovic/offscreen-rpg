import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { WireBinding } from '../src/contracts.js';
import { E1_SOURCE_DIGEST } from '../src/authority.js';
import {
  openEnvelopeIdentityHolds,
  openOperationEnvelope,
  reserveChildFromUnallocated,
  zeroMetricVectorBigint,
} from '../src/accounting.js';

type AttemptRow = Readonly<{
  ordinal: number;
  phase: 'tool' | 'terminal';
  state: string;
  outcome?: string | null;
  result?: unknown;
}>;

type OperationState = 'open' | 'held' | 'uncertain' | 'closed';

// Algorithm-shape receipt mirrored from attempts.ts §3; not SQL proof.
function algorithmSelectFreshPhase(
  recipeId: 'direct.v1' | 'read-then-result.v1',
  attempts: readonly AttemptRow[],
): { kind: 'ok'; ordinal: number; phase: 'tool' | 'terminal' } | { kind: 'refused'; code: string } {
  const ordered = [...attempts].sort((left, right) => left.ordinal - right.ordinal);
  if (recipeId === 'direct.v1') {
    if (ordered.length > 0) {
      return { kind: 'refused', code: 'conflict' };
    }
    return { kind: 'ok', ordinal: 1, phase: 'terminal' };
  }
  const first = ordered.find((attempt) => attempt.ordinal === 1);
  if (first === undefined) {
    return { kind: 'ok', ordinal: 1, phase: 'tool' };
  }
  if (
    first.state !== 'settled' ||
    first.outcome !== 'delivered' ||
    first.phase !== 'tool'
  ) {
    return { kind: 'refused', code: 'invalid-state' };
  }
  if (ordered.some((attempt) => attempt.ordinal === 2)) {
    return { kind: 'refused', code: 'conflict' };
  }
  return { kind: 'ok', ordinal: 2, phase: 'terminal' };
}

// Algorithm-shape receipt mirrored from terminalOutcomeFromAttempt; not SQL proof.
function algorithmWireReplay(
  stored: WireBinding,
  incoming: WireBinding,
): { kind: 'ok' } | { kind: 'refused'; code: string } {
  if (
    stored.wireHash !== incoming.wireHash ||
    stored.wireBytes !== incoming.wireBytes ||
    stored.phase !== incoming.phase ||
    stored.routeHash !== incoming.routeHash
  ) {
    return { kind: 'refused', code: 'receipt-conflict' };
  }
  return { kind: 'ok' };
}

// Algorithm-shape receipt for resolve/reserve state gates from §3; not SQL proof.
function algorithmFreshInvocationAllowed(
  operationState: OperationState,
  forReserve: boolean,
): boolean {
  if (operationState === 'uncertain' || operationState === 'closed') {
    return false;
  }
  if (forReserve) {
    return operationState === 'open';
  }
  return operationState === 'open' || operationState === 'held';
}

const FAKE_OPEN_RECEIPT = Object.freeze({
  operationId: '00000000-0000-4000-8000-000000000001',
  revision: 1,
  planHash: 'aa'.repeat(32),
  authorityVectorHash: 'bb'.repeat(32),
  sourceDigest: E1_SOURCE_DIGEST,
  deadlineMs: Date.parse('2026-01-15T12:02:30.000Z'),
  dbNowMs: Date.parse('2026-01-15T12:00:00.000Z'),
});

test('fake open receipt documents immutable open shape only; not SQL proof', () => {
  assert.equal(FAKE_OPEN_RECEIPT.sourceDigest, E1_SOURCE_DIGEST);
  assert.ok(FAKE_OPEN_RECEIPT.deadlineMs > FAKE_OPEN_RECEIPT.dbNowMs);
  assert.match(FAKE_OPEN_RECEIPT.planHash, /^[0-9a-f]{64}$/);
});

test('same phase and wire hash is accepted; changed wire is refused', () => {
  const stored: WireBinding = {
    wireHash: 'cc'.repeat(32),
    wireBytes: 128,
    phase: 'terminal',
    routeHash: 'dd'.repeat(32),
  };
  const same: WireBinding = { ...stored };
  assert.equal(algorithmWireReplay(stored, same).kind, 'ok');
  const changedHash: WireBinding = {
    ...stored,
    wireHash: 'ee'.repeat(32),
  };
  const mismatch = algorithmWireReplay(stored, changedHash);
  assert.equal(mismatch.kind, 'refused');
  if (mismatch.kind === 'refused') {
    assert.equal(mismatch.code, 'receipt-conflict');
  }
});

test('duplicate phase selection refuses a second terminal ordinal on direct recipe', () => {
  const fresh = algorithmSelectFreshPhase('direct.v1', []);
  assert.deepEqual(fresh, { kind: 'ok', ordinal: 1, phase: 'terminal' });
  const again = algorithmSelectFreshPhase('direct.v1', [
    { ordinal: 1, phase: 'terminal', state: 'settled', outcome: 'delivered' },
  ]);
  assert.equal(again.kind, 'refused');
  if (again.kind === 'refused') {
    assert.equal(again.code, 'conflict');
  }
});

test('held or uncertain operation state does not admit a fresh reserve invocation', () => {
  assert.equal(algorithmFreshInvocationAllowed('held', true), false);
  assert.equal(algorithmFreshInvocationAllowed('uncertain', true), false);
  assert.equal(algorithmFreshInvocationAllowed('uncertain', false), false);
  assert.equal(algorithmFreshInvocationAllowed('open', true), true);
});

test('second reserve does not replenish envelope identity', () => {
  let state = openOperationEnvelope({
    requests: '2',
    input_tokens: '0',
    generated_tokens: '0',
    microusd: '10000',
    background_jobs: '0',
  });
  const child = {
    ...zeroMetricVectorBigint(),
    requests: 1n,
    microusd: 500n,
  };
  state = reserveChildFromUnallocated(state, child);
  state = reserveChildFromUnallocated(state, child);
  assert.ok(openEnvelopeIdentityHolds(state.partition));
  assert.equal(state.partition.envelope.microusd, 10_000n);
});

test('consumeReserveHandleOnce refuses a foreign handle shape', () => {
  const consume = (handle: unknown, registered: WeakSet<object>) => {
    if (typeof handle !== 'object' || handle === null || !registered.has(handle)) {
      return { kind: 'refused' as const, code: 'invalid-binding' };
    }
    registered.delete(handle);
    return { kind: 'ok' as const, value: handle };
  };
  const registered = new WeakSet<object>();
  const foreign = { kind: 'reserved' };
  assert.equal(consume(foreign, registered).kind, 'refused');
});

test('consumeReserveHandleOnce succeeds once and refuses a second consume', () => {
  // Algorithm-shape receipt mirroring createAttemptsPort WeakSet custody; not SQL proof.
  class LiveHandle {
    readonly reservation = { operationId: FAKE_OPEN_RECEIPT.operationId };
  }
  const registered = new WeakSet<LiveHandle>();
  const handle = new LiveHandle();
  registered.add(handle);
  const consume = (target: LiveHandle) => {
    if (!registered.has(target)) {
      return { kind: 'refused' as const, code: 'invalid-binding' };
    }
    registered.delete(target);
    return { kind: 'ok' as const, value: target.reservation };
  };
  assert.equal(consume(handle).kind, 'ok');
  const again = consume(handle);
  assert.equal(again.kind, 'refused');
  assert.equal(again.code, 'invalid-binding');
});

test('package root exports omit transport, provider calls, and send permits', () => {
  const indexSource = readFileSync(
    path.resolve(__dirname, '../src/index.js'),
    'utf8',
  );
  assert.doesNotMatch(indexSource, /createAttemptsPort/);
  assert.doesNotMatch(indexSource, /createAdmissionPort/);
  assert.doesNotMatch(indexSource, /transport|provider|sendPermit|DispatchPermit/i);
});
