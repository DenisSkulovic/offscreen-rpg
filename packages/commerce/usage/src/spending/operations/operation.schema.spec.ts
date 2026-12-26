import { expect, test } from 'vitest';
import { MAX_BIGINT } from '../../money/money.rules.js';
import {
  bindInput,
  closeInput,
  deliverabilityInput,
  headroomInput,
  openInput,
} from './operation.schema.js';

const ID = '00000000-0000-4000-8000-000000000001';
const STORY = '00000000-0000-4000-8000-000000000002';

function makeAllocation(changes: Readonly<Record<string, unknown>> = {}) {
  return {
    source: 'llm',
    provider: 'openrouter',
    item: 'model',
    maxMicrousd: 1n,
    ...changes,
  };
}

/** `count` allocations of distinct routes. */
function makeRoutes(count: number) {
  return Array.from({ length: count }, (_, place) =>
    makeAllocation({ item: `model-${String(place)}` }),
  );
}

function makeOpening(changes: Readonly<Record<string, unknown>> = {}) {
  return {
    taskKey: 'task',
    mode: 'scripted',
    accountId: ID,
    allocations: [makeAllocation()],
    maxAttempts: 1,
    deadline: '2026-12-21T00:00:00.000Z',
    actorId: 'actor',
    purpose: 'test',
    storyId: null,
    ...changes,
  };
}

test.each([
  { count: 0, accepted: false },
  { count: 1, accepted: true },
  { count: 8, accepted: true },
  { count: 9, accepted: false },
])(
  'USG-267 whether an operation may have $count allocations, opened or asked about: $accepted',
  ({ count, accepted }) => {
    const allocations = makeRoutes(count);

    const opened = openInput.safeParse(makeOpening({ allocations }));
    const checked = headroomInput.safeParse({
      accountId: ID,
      mode: 'scripted',
      allocations,
    });

    expect([opened.success, checked.success]).toStrictEqual([
      accepted,
      accepted,
    ]);
  },
);

test('USG-115 two allocations of one route are refused', () => {
  const allocations = [
    makeAllocation({ maxMicrousd: 1n }),
    makeAllocation({ maxMicrousd: 2n }),
  ];

  const { success } = openInput.safeParse(makeOpening({ allocations }));

  expect(success).toBe(false);
});

test.each([
  { of: 'zero', amounts: [0n], accepted: false },
  { of: 'less than zero', amounts: [-1n], accepted: false },
  { of: '1 micro-USD', amounts: [1n], accepted: true },
  { of: 'the largest amount', amounts: [MAX_BIGINT], accepted: true },
  {
    of: 'the largest amount in two parts',
    amounts: [MAX_BIGINT - 1n, 1n],
    accepted: true,
  },
  {
    of: 'more than the largest amount',
    amounts: [MAX_BIGINT, 1n],
    accepted: false,
  },
])(
  'USG-115 USG-265 whether allocations of $of make a cap: $accepted',
  ({ amounts, accepted }) => {
    const allocations = amounts.map((maxMicrousd, place) =>
      makeAllocation({ item: `model-${String(place)}`, maxMicrousd }),
    );

    const { success } = openInput.safeParse(makeOpening({ allocations }));

    expect(success).toBe(accepted);
  },
);

test('USG-11 USG-66 two spellings of one allocation set read the same, and their sum is the cap', () => {
  const first = makeAllocation({ item: 'a', maxMicrousd: 300n });
  const second = makeAllocation({ item: 'b', maxMicrousd: 200n });

  const forward = openInput.parse(
    makeOpening({ allocations: [first, second] }),
  );
  const backward = openInput.parse(
    makeOpening({ allocations: [second, first] }),
  );
  const asked = headroomInput.parse({
    accountId: ID,
    mode: 'scripted',
    allocations: [second, first],
  });

  expect(forward.allocations).toStrictEqual([first, second]);
  expect(backward).toStrictEqual(forward);
  expect(asked.allocations).toStrictEqual([first, second]);
  expect([forward.capMicrousd, asked.capMicrousd]).toStrictEqual([500n, 500n]);
});

test.each([
  { field: 'taskKey' },
  { field: 'purpose' },
  { field: 'actorId' },
  { field: 'storyId' },
])(
  'USG-46 the $field of an opening has 1 to 256 UTF-8 bytes without NUL',
  ({ field }) => {
    const texts = ['é'.repeat(128), 'é'.repeat(129), '', 'a\0b'];

    const accepted = texts.map(
      (text) => openInput.safeParse(makeOpening({ [field]: text })).success,
    );

    expect(accepted).toStrictEqual([true, false, false, false]);
  },
);

test('USG-114 an operation is opened with an id of what the work is for, or with none', () => {
  const stories = [STORY, null, undefined, '', 'a\0b', 'é'.repeat(129)];

  const accepted = stories.map(
    (storyId) => openInput.safeParse(makeOpening({ storyId })).success,
  );

  expect(accepted).toStrictEqual([true, true, false, false, false, false]);
});

test.each([{ part: 'source' }, { part: 'provider' }, { part: 'item' }])(
  'USG-46 USG-271 the $part of an allocation is within 256 bytes and never holds the separator U+001F',
  ({ part }) => {
    const texts = ['x'.repeat(256), 'x'.repeat(257), 'a\u001Fb'];

    const accepted = texts.map(
      (text) =>
        openInput.safeParse(
          makeOpening({ allocations: [makeAllocation({ [part]: text })] }),
        ).success,
    );

    expect(accepted).toStrictEqual([true, false, false]);
  },
);

test.each([
  { attempts: 0, accepted: false },
  { attempts: 1, accepted: true },
  { attempts: 1000, accepted: true },
  { attempts: 1001, accepted: false },
  { attempts: 1.5, accepted: false },
])(
  'USG-264 whether an operation may allow $attempts attempts: $accepted',
  ({ attempts, accepted }) => {
    const { success } = openInput.safeParse(
      makeOpening({ maxAttempts: attempts }),
    );

    expect(success).toBe(accepted);
  },
);

test.each([
  { id: ID, accepted: true },
  { id: 'not-an-id', accepted: false },
])(
  'USG-277 whether $id names an account or an operation: $accepted',
  ({ id, accepted }) => {
    const answers = [
      openInput.safeParse(makeOpening({ accountId: id })),
      headroomInput.safeParse({
        accountId: id,
        mode: 'scripted',
        allocations: [makeAllocation()],
      }),
      bindInput.safeParse({ operationId: id, execution: 'exec-1' }),
      closeInput.safeParse({
        operationId: id,
        execution: 'exec-1',
        outcome: 'failed',
      }),
      deliverabilityInput.safeParse({ operationId: id }),
    ];

    expect(answers.map(({ success }) => success)).toStrictEqual(
      answers.map(() => accepted),
    );
  },
);

test('USG-46 an execution reference has 1 to 256 UTF-8 bytes', () => {
  const texts = ['é'.repeat(128), 'é'.repeat(129), ''];

  const accepted = texts.map((execution) => [
    bindInput.safeParse({ operationId: ID, execution }).success,
    closeInput.safeParse({ operationId: ID, execution, outcome: 'failed' })
      .success,
  ]);

  expect(accepted).toStrictEqual([
    [true, true],
    [false, false],
    [false, false],
  ]);
});

test('USG-33 an operation closes as delivered or failed, and as nothing else', () => {
  const outcomes = ['delivered', 'failed', 'cancelled', undefined];

  const accepted = outcomes.map(
    (outcome) =>
      closeInput.safeParse({ operationId: ID, execution: null, outcome })
        .success,
  );

  expect(accepted).toStrictEqual([true, true, false, false]);
});
