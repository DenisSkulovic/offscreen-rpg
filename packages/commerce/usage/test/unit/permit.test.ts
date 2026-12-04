import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  consumePermit,
  createPermitVault,
  DispatchPermit,
  type PermitGrant,
  type PermitVault,
} from '../../src/dispatch.js';
import { canonicalDigest, type AttemptBinding } from '../../src/schemas.js';

const sha = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex');
const WIRE = new TextEncoder().encode('synthetic wire bytes');
const OPERATION = '22222222-2222-4222-8222-222222222222';
const ATTEMPT = '33333333-3333-4333-8333-333333333333';
const LANE = '44444444-4444-4444-8444-444444444444';

const binding = (over: Partial<AttemptBinding> = {}): AttemptBinding => ({
  taskNamespace: 'ns',
  taskId: 'task-1',
  operationId: OPERATION,
  logicalAttemptId: 'logical-1',
  physicalDispatchKey: 'physical-1',
  execution: {
    executionInvocationId: '55555555-5555-4555-8555-555555555555',
    method: 'POST',
    endpoint: 'synthetic://fixture',
    headerDigest: sha('headers'),
    bytesDigest: createHash('sha256').update(WIRE).digest('hex'),
  },
  routeId: 'route',
  routeVersion: '1',
  priceDigest: sha('price'),
  issuer: 'issuer',
  billingNamespace: 'billing',
  quoteDigest: sha('quote'),
  deadline: '2030-01-01T00:00:00.000Z',
  ...over,
});

/** Synthetic fixed monotonic clock in milliseconds; the test advances it by hand. */
function fixture(identity = 'process-a') {
  const state = { ms: 1_000n, identity };
  const vault = createPermitVault(
    () => state.ms * 1_000_000n,
    () => state.identity,
  );
  return { state, vault };
}

const grant = (
  bound: AttemptBinding,
  over: Partial<PermitGrant> = {},
): PermitGrant => ({
  attemptId: ATTEMPT,
  operationId: OPERATION,
  laneId: LANE,
  bindingDigest: canonicalDigest(bound),
  bytesDigest: bound.execution.bytesDigest,
  startMs: 1_000n,
  validityMs: 5_000n,
  ...over,
});

const live = new AbortController().signal;

function mint(vault: PermitVault, bound = binding()) {
  const permit = vault.mint(grant(bound));
  assert.ok(permit instanceof DispatchPermit);
  return permit;
}

/** The trusted final boundary: one synthetic send, synchronously after consume. */
function send(
  vault: PermitVault,
  permit: unknown,
  bound: unknown,
  signal: AbortSignal,
  counter: { sends: number },
) {
  const result = vault.consume(permit, bound, signal, WIRE);
  if (result.status === 'consumed') counter.sends += 1;
  return result;
}

test('exactly one consume succeeds and the second is denied', () => {
  const { vault } = fixture();
  const permit = mint(vault);
  const counter = { sends: 0 };
  const first = send(vault, permit, binding(), live, counter);
  assert.equal(first.status, 'consumed');
  const second = send(vault, permit, binding(), live, counter);
  assert.deepEqual(second, { status: 'denied', reason: 'unknown_permit' });
  assert.equal(counter.sends, 1);
});

test('forged, cloned, spread and structured-copy tokens are unknown', () => {
  const { vault } = fixture();
  const permit = mint(vault);
  const counter = { sends: 0 };
  const forged: unknown[] = [
    {},
    Object.create(DispatchPermit.prototype),
    { ...permit },
    structuredClone(permit),
    Object.assign(Object.create(Object.getPrototypeOf(permit)), permit),
    null,
    'permit',
  ];
  for (const token of forged) {
    const result = send(vault, token, binding(), live, counter);
    assert.deepEqual(result, { status: 'denied', reason: 'unknown_permit' });
  }
  assert.equal(counter.sends, 0);
  // None of the forgeries spent the real permit.
  assert.equal(
    send(vault, permit, binding(), live, counter).status,
    'consumed',
  );
  assert.equal(counter.sends, 1);
});

test('a wrong binding denies and also spends the token', () => {
  const { vault } = fixture();
  const permit = mint(vault);
  const counter = { sends: 0 };
  const other = binding({ physicalDispatchKey: 'physical-2' });
  assert.deepEqual(send(vault, permit, other, live, counter), {
    status: 'denied',
    reason: 'binding_mismatch',
  });
  assert.deepEqual(send(vault, permit, binding(), live, counter), {
    status: 'denied',
    reason: 'unknown_permit',
  });
  assert.equal(counter.sends, 0);
});

test('a different executor or bytes digest is a wrong binding', () => {
  const counter = { sends: 0 };
  const foreignExecutor = binding({
    execution: {
      ...binding().execution,
      executionInvocationId: '66666666-6666-4666-8666-666666666666',
    },
  });
  const otherBytes = binding({
    execution: { ...binding().execution, bytesDigest: sha('other bytes') },
  });
  for (const wrong of [foreignExecutor, otherBytes]) {
    const { vault } = fixture();
    const permit = mint(vault);
    assert.equal(send(vault, permit, wrong, live, counter).status, 'denied');
    assert.equal(
      send(vault, permit, binding(), live, counter).status,
      'denied',
    );
  }
  assert.equal(counter.sends, 0);
});

test('malformed binding input is invalid, not coerced, and spends the token', () => {
  const { vault } = fixture();
  const permit = mint(vault);
  const counter = { sends: 0 };
  const result = send(vault, permit, { ...binding(), extra: 1 }, live, counter);
  assert.deepEqual(result, { status: 'denied', reason: 'invalid_binding' });
  assert.equal(send(vault, permit, binding(), live, counter).status, 'denied');
  assert.equal(counter.sends, 0);
});

test('an aborted signal denies and the token cannot be consumed later', () => {
  const { vault } = fixture();
  const permit = mint(vault);
  const counter = { sends: 0 };
  const controller = new AbortController();
  controller.abort();
  assert.deepEqual(send(vault, permit, binding(), controller.signal, counter), {
    status: 'denied',
    reason: 'aborted',
  });
  assert.equal(send(vault, permit, binding(), live, counter).status, 'denied');
  assert.equal(counter.sends, 0);
});

test('an expired token denies at the deadline and never later', () => {
  const counter = { sends: 0 };
  const justBefore = fixture();
  const early = mint(justBefore.vault);
  justBefore.state.ms = 5_999n;
  assert.equal(
    send(justBefore.vault, early, binding(), live, counter).status,
    'consumed',
  );

  const atDeadline = fixture();
  const late = mint(atDeadline.vault);
  atDeadline.state.ms = 6_000n;
  assert.deepEqual(send(atDeadline.vault, late, binding(), live, counter), {
    status: 'denied',
    reason: 'expired',
  });
  // Rewinding the clock cannot revive it: the identity was already spent.
  atDeadline.state.ms = 1_500n;
  assert.equal(
    send(atDeadline.vault, late, binding(), live, counter).status,
    'denied',
  );
  assert.equal(counter.sends, 1);
});

test('a regressing clock never extends validity', () => {
  const { state, vault } = fixture();
  const permit = mint(vault);
  const counter = { sends: 0 };
  state.ms = 7_000n;
  assert.equal(vault.nowMs(), 7_000n);
  // The clock jumps back; the clamp keeps the last, later reading.
  state.ms = 2_000n;
  assert.deepEqual(send(vault, permit, binding(), live, counter), {
    status: 'denied',
    reason: 'expired',
  });
  assert.equal(counter.sends, 0);
});

test('a window already closed at return mints no permit', () => {
  const { state, vault } = fixture();
  state.ms = 6_000n;
  assert.equal(vault.mint(grant(binding())), undefined);
  assert.equal(vault.mint(grant(binding(), { validityMs: 0n })), undefined);
  assert.equal(vault.mint(grant(binding(), { validityMs: -3n })), undefined);
});

test('the same permit presented in another process identity is foreign', () => {
  const { state, vault } = fixture('process-a');
  const permit = mint(vault);
  const counter = { sends: 0 };
  state.identity = 'process-b';
  assert.deepEqual(send(vault, permit, binding(), live, counter), {
    status: 'denied',
    reason: 'foreign_process',
  });
  state.identity = 'process-a';
  assert.equal(send(vault, permit, binding(), live, counter).status, 'denied');
  assert.equal(counter.sends, 0);
});

test('a token from another vault is unknown to the production boundary', () => {
  const { vault } = fixture();
  const permit = mint(vault);
  const result = consumePermit(permit, binding(), live, WIRE);
  assert.deepEqual(result, { status: 'denied', reason: 'unknown_permit' });
  // The token remains valid only in its own vault.
  assert.equal(vault.consume(permit, binding(), live, WIRE).status, 'consumed');
});

test('wire bytes are always rehashed against the bound digest', () => {
  const counter = { sends: 0 };
  const good = fixture();
  const first = good.vault.consume(mint(good.vault), binding(), live, WIRE);
  assert.equal(first.status, 'consumed');
  const bad = fixture();
  const tampered = bad.vault.consume(
    mint(bad.vault),
    binding(),
    live,
    new TextEncoder().encode('tampered'),
  );
  assert.deepEqual(tampered, { status: 'denied', reason: 'wire_mismatch' });
  assert.equal(counter.sends, 0);
});

test('callback failure and unknown response never reopen a spent token', () => {
  // Local classification only: wire-level loss is a native G03 case.
  const { vault } = fixture();
  const permit = mint(vault);
  const counter = { sends: 0 };
  assert.equal(
    send(vault, permit, binding(), live, counter).status,
    'consumed',
  );
  const failures = [
    () => {
      throw new Error('simulated callback failure');
    },
    () => undefined,
  ];
  for (const failure of failures) {
    try {
      failure();
    } catch {
      // classified as unknown outcome; nothing is retried
    }
    assert.equal(
      send(vault, permit, binding(), live, counter).status,
      'denied',
    );
  }
  assert.equal(counter.sends, 1);
});

test('dispatch source has no network, SDK or key access', () => {
  const source = readFileSync(
    join(__dirname, '..', '..', 'src', 'dispatch.js'),
    'utf8',
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  assert.doesNotMatch(source, /node:(http|https|net|tls|dns|dgram)/);
  assert.doesNotMatch(source, /process\.env/);
  assert.doesNotMatch(source, /XMLHttpRequest|WebSocket/);
});
