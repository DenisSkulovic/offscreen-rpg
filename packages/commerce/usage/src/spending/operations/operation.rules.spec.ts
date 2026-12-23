// Specification: what may be done with an operation (USG-11, USG-14, USG-15, USG-17, USG-20,
// USG-33, USG-58, USG-64), decided from plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CountedLimit } from '../../allowance/limits/limit.rules.js';
import type { DenyReason } from '../../transaction/refusal.rules.js';
import {
  boundTo,
  decideBinding,
  decideClosing,
  decideDeliverability,
  replayedOpening,
  spendingRefusal,
  windowsToJoin,
  type OperationFacts,
} from './operation.rules.js';
import { openInput } from './operation.schema.js';
import {
  LIMIT_ACCOUNT as ACCOUNT,
  limitRow,
} from '../../../test/fixtures/limit-row.js';

const denied = (reason: DenyReason) => ({ status: 'denied', reason });

const only = (answer: object) => ({ answer, write: false });

const write = (answer: object) => ({ answer, write: true });

const CLOSED = '2026-12-22T10:00:00.000Z';

const operation = (values: Partial<OperationFacts> = {}): OperationFacts => ({
  execution: null,
  closedAt: null,
  outcome: null,
  ...values,
});

test('USG-14 an open operation is bound to one execution, once', () => {
  const bound = { status: 'bound' };
  assert.deepEqual(decideBinding(operation(), 'exec-1'), write(bound));
  const held = operation({ execution: 'exec-1' });
  assert.deepEqual(decideBinding(held, 'exec-1'), only(bound));
  assert.deepEqual(decideBinding(held, 'exec-2'), only({ status: 'conflict' }));
  assert.deepEqual(
    decideBinding(undefined, 'exec-1'),
    only(denied('operation_missing')),
  );
  assert.deepEqual(
    decideBinding(operation({ closedAt: CLOSED }), 'exec-1'),
    only(denied('operation_closed')),
  );
  // A repeated binding is answered after the closure as before it.
  assert.deepEqual(
    decideBinding({ ...held, closedAt: CLOSED }, 'exec-1'),
    only(bound),
  );
});

test('USG-15 only the bound execution acts on an operation; one never bound answers to none', () => {
  const bound = operation({ execution: 'exec-1' });
  const mismatch = denied('execution_mismatch');
  assert.equal(boundTo(bound, 'exec-1'), bound);
  assert.deepEqual(boundTo(bound, 'exec-2'), mismatch);
  assert.deepEqual(boundTo(bound, null), mismatch);
  assert.deepEqual(boundTo(operation(), 'exec-1'), mismatch);
  assert.deepEqual(boundTo(operation(), null), operation());
  assert.deepEqual(boundTo(undefined, 'exec-1'), denied('operation_missing'));
});

test('USG-33 an operation closes once, under its own execution, with one outcome', () => {
  const closed = { status: 'closed' };
  const ask = { execution: 'exec-1', outcome: 'failed' } as const;
  const held = operation({ execution: 'exec-1' });
  assert.deepEqual(decideClosing(held, ask), write(closed));
  assert.deepEqual(
    decideClosing(operation(), { ...ask, execution: null }),
    write(closed),
  );
  assert.deepEqual(
    decideClosing(held, { ...ask, execution: 'exec-2' }),
    only(denied('execution_mismatch')),
  );
  assert.deepEqual(
    decideClosing(undefined, ask),
    only(denied('operation_missing')),
  );
  const done = { ...held, closedAt: CLOSED, outcome: 'failed' } as const;
  assert.deepEqual(decideClosing(done, ask), only(closed));
  assert.deepEqual(
    decideClosing(done, { ...ask, outcome: 'delivered' }),
    only({ status: 'conflict' }),
  );
});

test('USG-17 USG-20 a closed operation, a passed deadline and the payer refuse spending, in that order', () => {
  const op = { closedAt: null, expired: false };
  assert.equal(spendingRefusal(op, undefined), undefined);
  assert.equal(spendingRefusal(op, 'frozen'), 'frozen');
  assert.equal(
    spendingRefusal({ ...op, expired: true }, 'frozen'),
    'operation_expired',
  );
  assert.equal(
    spendingRefusal({ closedAt: CLOSED, expired: true }, 'frozen'),
    'operation_closed',
  );
});

test('USG-58 an open operation is deliverable with nothing reserved or authorized, and every reason is named', () => {
  for (const [states, reasons] of [
    [[], []],
    [['settled', 'released'], []],
    [['reserved'], ['attempt_reserved']],
    [['settled', 'authorized'], ['attempt_authorized']],
    [
      ['authorized', 'reserved'],
      ['attempt_reserved', 'attempt_authorized'],
    ],
  ] as const) {
    assert.deepEqual(
      decideDeliverability({ closed: false, states }),
      reasons.length === 0
        ? { status: 'clear' }
        : { status: 'blocked', reasons },
    );
    assert.deepEqual(decideDeliverability({ closed: true, states }), {
      status: 'closed',
    });
  }
  assert.deepEqual(decideDeliverability(undefined), { status: 'absent' });
});

const TEXT = { source: 'llm', provider: 'openrouter', item: 'model-a' };

const LARGE = { ...TEXT, item: 'model-b' };

const IMAGE = { source: 'image', provider: 'openrouter', item: 'image-a' };

const alloc = (route: typeof TEXT, maxMicrousd: bigint) => ({
  ...route,
  maxMicrousd,
});

const counted = (
  limit: ReturnType<typeof limitRow>,
  remainingMicrousd: bigint,
  newestWindow: CountedLimit['newestWindow'] = null,
): CountedLimit => ({
  limit,
  settledMicrousd: 0n,
  heldMicrousd: 0n,
  countedMicrousd: 0n,
  remainingMicrousd,
  periodStart: null,
  periodEnd: null,
  newestWindow,
});

const allowance = limitRow();

const asked = openInput.parse({
  taskKey: 'task',
  mode: 'scripted',
  accountId: ACCOUNT,
  allocations: [alloc(TEXT, 300n), alloc(LARGE, 200n)],
  maxAttempts: 2,
  deadline: '2030-01-01T00:00:00.000Z',
  actorId: 'actor',
  purpose: 'opening',
  storyId: 'story-1',
});

const stored = {
  operationId: 'operation',
  mode: 'scripted',
  accountId: ACCOUNT,
  maxAttempts: 2,
  sameDeadline: true,
  actorId: 'actor',
  purpose: 'opening',
  storyId: 'story-1',
  allocations: [
    { ...LARGE, capMicrousd: 200n },
    { ...TEXT, capMicrousd: 300n },
  ],
} as const;

test('USG-11 a used task key answers with its operation, its allocations compared as a set', () => {
  assert.equal(replayedOpening(undefined, asked), undefined);
  assert.deepEqual(replayedOpening(stored, asked), {
    status: 'existing',
    operationId: 'operation',
  });
});

test('USG-11 a used task key conflicts when any opening input differs', () => {
  const [large, text] = stored.allocations;
  for (const change of [
    { mode: 'live' },
    { accountId: 'another' },
    { maxAttempts: 3 },
    { sameDeadline: false },
    { actorId: 'another' },
    { purpose: 'another' },
    { storyId: null },
    { allocations: [large] },
    { allocations: [large, { ...text, capMicrousd: 301n }] },
    { allocations: [large, { ...text, item: 'model-c' }] },
    { allocations: [large, text, { ...IMAGE, capMicrousd: 1n }] },
  ] as const) {
    assert.deepEqual(
      replayedOpening({ ...stored, ...change }, asked),
      { status: 'conflict' },
      Object.keys(change).join(),
    );
  }
});

test('USG-64 an operation joins each elapsed limit’s current window, or opens one at its admission time', () => {
  const at = '2026-12-22T10:00:00.000000Z';
  const window = {
    startsAt: '2026-12-22T09:30:00.000000Z',
    endsAt: '2026-12-22T10:30:00.000000Z',
    settledMicrousd: 0n,
  };
  const elapsed = (id: string, current?: boolean) =>
    counted(
      limitRow({ id, window: 'elapsed', durationMinutes: 60 }),
      1n,
      current === undefined ? null : { ...window, current },
    );
  assert.deepEqual(
    windowsToJoin(
      [
        counted(allowance, 1n),
        elapsed('current', true),
        elapsed('ended', false),
        elapsed('never'),
      ],
      at,
    ),
    [
      { limitId: 'current', startsAt: window.startsAt, opensMinutes: null },
      { limitId: 'ended', startsAt: at, opensMinutes: 60 },
      { limitId: 'never', startsAt: at, opensMinutes: 60 },
    ],
  );
});
