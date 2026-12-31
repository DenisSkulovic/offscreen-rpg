import { expect, test } from 'vitest';
import {
  LARGE,
  makeCounted,
  makeWindow,
  SCOPE as TEXT,
} from '../../../test/fixtures/limit-facts.js';
import { LIMIT_ACCOUNT as ACCOUNT } from '../../../test/fixtures/limit-row.js';
import {
  boundTo,
  countRefusal,
  countsAsOpen,
  decideBinding,
  decideClosing,
  decideDeliverability,
  releasedOnRoute,
  replayedOpening,
  spendingRefusal,
  windowsToJoin,
} from './operation.rules.js';
import type {
  JoinedWindow,
  OpenedOperation,
  OperationFacts,
} from './operation.rules.js';
import { openInput } from './operation.schema.js';

const AT = '2026-12-22T10:00:00.000000Z';
const HOUR_BEFORE = '2026-12-22T09:00:00.000Z';
const STORY = '00000000-0000-4000-8000-000000000009';
const IMAGE = { source: 'image', provider: 'openrouter', item: 'image-a' };
const TEXT_HELD = { ...TEXT, capMicrousd: 300n };
const LARGE_HELD = { ...LARGE, capMicrousd: 200n };
/** The first request for the task that `makeOpened()` answers. */
const ASKED = openInput.parse({
  taskKey: 'task',
  mode: 'scripted',
  accountId: ACCOUNT,
  allocations: [
    { ...TEXT, maxMicrousd: 300n },
    { ...LARGE, maxMicrousd: 200n },
  ],
  maxAttempts: 2,
  deadline: '2030-01-01T00:00:00.000Z',
  actorId: 'actor',
  purpose: 'opening',
  subjectId: STORY,
});

function makeOperation(changes: Partial<OperationFacts> = {}): OperationFacts {
  return { execution: null, closedAt: null, outcome: null, ...changes };
}

function makeOpened(changes: Partial<OpenedOperation> = {}): OpenedOperation {
  return {
    operationId: 'operation',
    mode: 'scripted',
    accountId: ACCOUNT,
    maxAttempts: 2,
    sameDeadline: true,
    actorId: 'actor',
    purpose: 'opening',
    subjectId: STORY,
    allocations: [LARGE_HELD, TEXT_HELD],
    ...changes,
  };
}

test('USG-14 an open operation without an execution is bound to the one named', () => {
  const decided = decideBinding(makeOperation(), 'exec-1');

  expect(decided).toStrictEqual({ answer: { kind: 'bound' }, write: true });
});

test.each([
  { when: 'open', closedAt: null },
  { when: 'closed', closedAt: AT },
])(
  'USG-125 a repeated binding of an operation that is $when is answered and not written',
  ({ closedAt }) => {
    const operation = makeOperation({ execution: 'exec-1', closedAt });

    const decided = decideBinding(operation, 'exec-1');

    expect(decided).toStrictEqual({ answer: { kind: 'bound' }, write: false });
  },
);

test('USG-126 a binding to another execution is a conflict and not written', () => {
  const operation = makeOperation({ execution: 'exec-1' });

  const decided = decideBinding(operation, 'exec-2');

  expect(decided).toStrictEqual({ answer: { kind: 'conflict' }, write: false });
});

test.each([
  { of: 'no operation', operation: undefined, code: 'operation_missing' },
  {
    of: 'a closed operation never bound',
    operation: makeOperation({ closedAt: AT }),
    code: 'operation_closed',
  },
])(
  'USG-14 USG-272 a binding of $of is refused with $code',
  ({ operation, code }) => {
    const decided = decideBinding(operation, 'exec-1');

    expect(decided).toStrictEqual({
      answer: { kind: 'refused', code },
      write: false,
    });
  },
);

test.each([
  { bound: 'exec-1', named: 'exec-1' },
  { bound: null, named: null },
])(
  'USG-15 USG-127 an operation bound to $bound answers to $named',
  ({ bound, named }) => {
    const operation = makeOperation({ execution: bound });

    const answer = boundTo(operation, named);

    expect(answer).toBe(operation);
  },
);

test.each([
  { bound: 'exec-1', named: 'exec-2' },
  { bound: 'exec-1', named: null },
  { bound: null, named: 'exec-1' },
])(
  'USG-15 USG-127 an operation bound to $bound refuses a caller that names $named',
  ({ bound, named }) => {
    const answer = boundTo(makeOperation({ execution: bound }), named);

    expect(answer).toStrictEqual({
      kind: 'refused',
      code: 'execution_mismatch',
    });
  },
);

test('USG-272 a call for an operation that does not exist is refused', () => {
  const answer = boundTo(undefined, 'exec-1');

  expect(answer).toStrictEqual({ kind: 'refused', code: 'operation_missing' });
});

test.each([
  { of: 'its execution', execution: 'exec-1', outcome: 'failed' },
  { of: 'its execution', execution: 'exec-1', outcome: 'delivered' },
  { of: 'no execution, never bound', execution: null, outcome: 'failed' },
] as const)(
  'USG-33 an open operation closes as $outcome in the name of $of',
  ({ execution, outcome }) => {
    const operation = makeOperation({ execution });

    const decided = decideClosing(operation, { execution, outcome });

    expect(decided).toStrictEqual({ answer: { kind: 'closed' }, write: true });
  },
);

test.each([
  {
    of: 'another execution',
    operation: makeOperation({ execution: 'exec-1' }),
    code: 'execution_mismatch',
  },
  { of: 'no operation', operation: undefined, code: 'operation_missing' },
])(
  'USG-127 USG-272 a closure of $of is refused with $code',
  ({ operation, code }) => {
    const decided = decideClosing(operation, {
      execution: 'exec-2',
      outcome: 'failed',
    });

    expect(decided).toStrictEqual({
      answer: { kind: 'refused', code },
      write: false,
    });
  },
);

test.each([
  { outcome: 'failed', kind: 'closed' },
  { outcome: 'delivered', kind: 'conflict' },
] as const)(
  'USG-201 USG-202 an operation closed as failed answers $kind when it is closed as $outcome, and is not written',
  ({ outcome, kind }) => {
    const operation = makeOperation({
      execution: 'exec-1',
      closedAt: AT,
      outcome: 'failed',
    });

    const decided = decideClosing(operation, { execution: 'exec-1', outcome });

    expect(decided).toStrictEqual({ answer: { kind }, write: false });
  },
);

test('USG-199 a route gets back what its own attempts held, and nothing of another route', () => {
  const released = [
    { ...TEXT, amount: 100n },
    { ...LARGE, amount: 7n },
    { ...TEXT, amount: 20n },
  ];

  const amounts = [TEXT, LARGE, IMAGE].map((route) =>
    releasedOnRoute(route, released),
  );

  expect(amounts).toStrictEqual([120n, 7n, 0n]);
});

test.each([
  { closedAt: null, expired: false, payer: undefined, code: undefined },
  { closedAt: null, expired: false, payer: 'frozen', code: 'frozen' },
  { closedAt: null, expired: true, payer: 'frozen', code: 'operation_expired' },
  { closedAt: AT, expired: true, payer: 'frozen', code: 'operation_closed' },
] as const)(
  'USG-20 USG-70 USG-134 USG-135 USG-141 spending is refused with $code while closed at $closedAt, expired $expired and the payer $payer',
  ({ closedAt, expired, payer, code }) => {
    const refusal = spendingRefusal({ closedAt, expired }, payer);

    expect(refusal).toBe(code);
  },
);

test.each([
  { states: [], holding: 'no attempt' },
  { states: ['settled', 'released'], holding: 'nothing' },
] as const)(
  'USG-58 the result of an open operation that holds $holding may be delivered',
  ({ states }) => {
    const answer = decideDeliverability({ closed: false, states });

    expect(answer).toStrictEqual({ kind: 'clear' });
  },
);

test.each([
  { states: ['reserved'], reasons: ['attempt_reserved'] },
  { states: ['settled', 'authorized'], reasons: ['attempt_authorized'] },
  {
    states: ['authorized', 'reserved'],
    reasons: ['attempt_reserved', 'attempt_authorized'],
  },
] as const)(
  'USG-206 the delivery of an open operation with attempts $states is blocked by $reasons',
  ({ states, reasons }) => {
    const answer = decideDeliverability({ closed: false, states });

    expect(answer).toStrictEqual({ kind: 'blocked', reasons });
  },
);

test.each([
  { states: [] },
  { states: ['settled', 'released'] },
  { states: ['reserved'] },
  { states: ['settled', 'authorized'] },
  { states: ['authorized', 'reserved'] },
] as const)(
  'USG-207 a closed operation with attempts $states answers closed',
  ({ states }) => {
    const answer = decideDeliverability({ closed: true, states });

    expect(answer).toStrictEqual({ kind: 'closed' });
  },
);

test('USG-208 the delivery of an operation that does not exist is absent', () => {
  const answer = decideDeliverability(undefined);

  expect(answer).toStrictEqual({ kind: 'absent' });
});

test('USG-11 a task key never used has no earlier answer', () => {
  const answer = replayedOpening(undefined, ASKED);

  expect(answer).toBeUndefined();
});

test('USG-11 a used task key answers with its operation, its allocations compared as a set', () => {
  const answer = replayedOpening(makeOpened(), ASKED);

  expect(answer).toStrictEqual({ kind: 'existing', operationId: 'operation' });
});

test.each<{
  readonly difference: string;
  readonly change: Partial<OpenedOperation>;
}>([
  { difference: 'mode', change: { mode: 'live' } },
  { difference: 'account', change: { accountId: 'another' } },
  { difference: 'number of attempts', change: { maxAttempts: 3 } },
  { difference: 'deadline', change: { sameDeadline: false } },
  { difference: 'actor', change: { actorId: 'another' } },
  { difference: 'purpose', change: { purpose: 'another' } },
  { difference: 'subject', change: { subjectId: null } },
  { difference: 'missing route', change: { allocations: [LARGE_HELD] } },
  {
    difference: 'amount',
    change: { allocations: [LARGE_HELD, { ...TEXT_HELD, capMicrousd: 301n }] },
  },
  {
    difference: 'item',
    change: { allocations: [LARGE_HELD, { ...TEXT_HELD, item: 'model-c' }] },
  },
  {
    difference: 'further route',
    change: {
      allocations: [LARGE_HELD, TEXT_HELD, { ...IMAGE, capMicrousd: 1n }],
    },
  },
])(
  'USG-121 a used task key with another $difference is a conflict',
  ({ change }) => {
    const answer = replayedOpening(makeOpened(change), ASKED);

    expect(answer).toStrictEqual({ kind: 'conflict' });
  },
);

test.each<{
  readonly when: string;
  readonly newestWindow: ReturnType<typeof makeWindow> | undefined;
  readonly joined: Pick<JoinedWindow, 'startsAt' | 'opensMinutes'>;
}>([
  {
    when: 'is current is counted in it',
    newestWindow: makeWindow(),
    joined: { startsAt: 'window-start', opensMinutes: null },
  },
  {
    when: 'has ended opens the next one at its admission time',
    newestWindow: makeWindow({ current: false }),
    joined: { startsAt: AT, opensMinutes: 60 },
  },
  {
    when: 'never opened opens the first at its admission time',
    newestWindow: undefined,
    joined: { startsAt: AT, opensMinutes: 60 },
  },
])(
  'USG-64 USG-103 USG-106 an operation under an elapsed limit whose window $when',
  ({ newestWindow, joined }) => {
    const elapsed = makeCounted(
      { id: 'elapsed', window: 'elapsed', durationMinutes: 60 },
      1n,
    );
    const counted = [makeCounted({}, 1n), { ...elapsed, newestWindow }];

    const windows = windowsToJoin(counted, AT);

    expect(windows).toStrictEqual([{ limitId: 'elapsed', ...joined }]);
  },
);

test.each([
  { closed: false, deadline: '2026-12-22T10:00:01.000Z', inFlight: false },
  { closed: true, deadline: '2026-12-22T09:00:01.000Z', inFlight: true },
  { closed: false, deadline: '2026-12-22T09:00:01.000Z', inFlight: true },
])(
  'USG-288 an operation closed: $closed, with the deadline $deadline and a call in flight: $inFlight, counts',
  (facts) => {
    expect(countsAsOpen(facts, AT)).toBe(true);
  },
);

test.each([
  { closed: false, deadline: AT, inFlight: false },
  { closed: true, deadline: '2026-12-22T10:00:01.000Z', inFlight: false },
  { closed: false, deadline: HOUR_BEFORE, inFlight: true },
])(
  'USG-288 an operation closed: $closed, with the deadline $deadline and a call in flight: $inFlight, counts no longer',
  (facts) => {
    expect(countsAsOpen(facts, AT)).toBe(false);
  },
);

test('USG-287 with two operations counted another one has room, with three it is too many', () => {
  expect([countRefusal(2), countRefusal(3)]).toStrictEqual([
    undefined,
    'too_many_open',
  ]);
});
