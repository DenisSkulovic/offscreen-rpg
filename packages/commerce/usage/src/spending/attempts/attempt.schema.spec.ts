import { expect, test } from 'vitest';
import { MAX_BIGINT } from '../../money/money.rules.js';
import {
  attemptClearanceInput,
  attemptInput,
  releaseInput,
  reserveInput,
} from './attempt.schema.js';

type Changes = Readonly<Record<string, unknown>>;

const ID = '00000000-0000-4000-8000-000000000001';

function makeCall(changes: Changes = {}) {
  return {
    operationId: ID,
    execution: 'exec-1',
    attemptKey: 'call-1',
    source: 'llm',
    provider: 'openrouter',
    item: 'model',
    amountMicrousd: 1n,
    ...changes,
  };
}

function makeClearance(changes: Changes = {}) {
  return {
    operationId: ID,
    attemptKey: 'call-1',
    binding: 'exec-1',
    ...changes,
  };
}

test('USG-57 a reservation may name only the expected existing attempt', () => {
  const calls = [{}, { expect: 'existing' }, { expect: 'new' }];

  const accepted = calls.map(
    (changes) => reserveInput.safeParse(makeCall(changes)).success,
  );

  expect(accepted).toStrictEqual([true, true, false]);
});

test.each([
  { with: 'everything it needs', changes: {}, accepted: true },
  { with: 'an empty binding', changes: { binding: '' }, accepted: false },
  {
    with: 'no attempt key',
    changes: { attemptKey: undefined },
    accepted: false,
  },
  { with: 'a further field', changes: { extra: 1 }, accepted: false },
])(
  'USG-56 USG-269 whether a clearance read with $with is accepted: $accepted',
  ({ changes, accepted }) => {
    const { success } = attemptClearanceInput.safeParse(makeClearance(changes));

    expect(success).toBe(accepted);
  },
);

test('USG-21 a release may carry only the proof that nothing was sent', () => {
  const releases = [
    {},
    { notSent: true },
    { notSent: false },
    { notSent: 'yes' },
    { other: true },
  ];

  const accepted = releases.map(
    (changes) =>
      releaseInput.safeParse({
        attemptId: ID,
        execution: 'exec-1',
        ...changes,
      }).success,
  );

  expect(accepted).toStrictEqual([true, true, false, false, false]);
});

test.each([
  { field: 'source' },
  { field: 'provider' },
  { field: 'item' },
  { field: 'attemptKey' },
  { field: 'execution' },
  { field: 'host' },
])('USG-46 the $field of a call has 1 to 256 UTF-8 bytes', ({ field }) => {
  const texts = ['é'.repeat(128), 'é'.repeat(129), ''];

  const accepted = texts.map(
    (text) => reserveInput.safeParse(makeCall({ [field]: text })).success,
  );

  expect(accepted).toStrictEqual([true, false, false]);
});

test.each([
  { amount: -1n, accepted: false },
  { amount: 0n, accepted: true },
  { amount: MAX_BIGINT, accepted: true },
  { amount: MAX_BIGINT + 1n, accepted: false },
])(
  'USG-265 whether $amount micro-USD may be reserved: $accepted',
  ({ amount, accepted }) => {
    const call = makeCall({ amountMicrousd: amount });

    const { success } = reserveInput.safeParse(call);

    expect(success).toBe(accepted);
  },
);

test('USG-277 a call about an attempt names its operation by a UUID', () => {
  const operationId = 'not-an-id';

  const answers = [
    reserveInput.safeParse(makeCall({ operationId })),
    attemptClearanceInput.safeParse(makeClearance({ operationId })),
  ];

  expect(answers.map(({ success }) => success)).toStrictEqual([false, false]);
});

test('USG-46 USG-269 an attempt is named by its UUID and an execution within bounds', () => {
  const names = [
    { attemptId: ID, execution: 'é'.repeat(128) },
    { attemptId: 'not-an-id', execution: 'exec-1' },
    { attemptId: ID, execution: 'é'.repeat(129) },
  ];

  const accepted = names.map((name) => [
    attemptInput.safeParse(name).success,
    releaseInput.safeParse(name).success,
  ]);

  expect(accepted).toStrictEqual([
    [true, true],
    [false, false],
    [false, false],
  ]);
});
