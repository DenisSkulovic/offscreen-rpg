import { expect, test } from 'vitest';
import {
  claimInput,
  correctInput,
  effectInput,
  postponeInput,
  settleInput,
} from './settlement.schema.js';

type Changes = Readonly<Record<string, unknown>>;

const ID = '00000000-0000-4000-8000-000000000001';

/** Whether a settlement and a correction that carry these fields are accepted. */
function acceptCost(changes: Changes): readonly boolean[] {
  return [
    settleInput.safeParse({
      attemptId: ID,
      outcome: { costUsd: '0.01', effectId: 'gen-1', ...changes },
    }).success,
    correctInput.safeParse({ attemptId: ID, costUsd: '0.01', ...changes })
      .success,
  ];
}

function acceptOutcome(changes: Changes): boolean {
  const outcome = { costUsd: '0.01', effectId: 'gen-1', ...changes };
  return settleInput.safeParse({ attemptId: ID, outcome }).success;
}

function acceptClaim(changes: Changes): boolean {
  return claimInput.safeParse({
    provider: 'openrouter',
    limit: 1,
    claimSeconds: 1,
    ...changes,
  }).success;
}

/** `count` measurements of different names. */
function makeMeasurements(count: number) {
  return Object.fromEntries(
    Array.from({ length: count }, (_, place) => [
      `measure_${String(place)}`,
      place,
    ]),
  );
}

test.each([
  { count: 20, accepted: true },
  { count: 21, accepted: false },
])(
  'USG-47 whether a settlement or a correction may carry $count measurements: $accepted',
  ({ count, accepted }) => {
    const answers = acceptCost({ measurements: makeMeasurements(count) });

    expect(answers).toStrictEqual([accepted, accepted]);
  },
);

test.each([
  { quantity: 0, accepted: true },
  { quantity: 12, accepted: true },
  { quantity: 1.5, accepted: false },
  { quantity: -1, accepted: false },
  { quantity: '12', accepted: false },
])(
  'USG-29 whether a measurement may be the quantity $quantity: $accepted',
  ({ quantity, accepted }) => {
    const answers = acceptCost({ measurements: { input_tokens: quantity } });

    expect(answers).toStrictEqual([accepted, accepted]);
  },
);

test.each([
  { of: '64 characters', costUsd: `1e${'0'.repeat(62)}`, accepted: true },
  { of: '65 characters', costUsd: `1e${'0'.repeat(63)}`, accepted: false },
])(
  'USG-266 whether a cost may have $of: $accepted',
  ({ costUsd, accepted }) => {
    const answers = acceptCost({ costUsd });

    expect(answers).toStrictEqual([accepted, accepted]);
  },
);

test.each([
  { of: '32 digits', costUsd: '1'.repeat(32), accepted: true },
  { of: '33 digits', costUsd: '1'.repeat(33), accepted: false },
  { of: 'an exponent of 18', costUsd: '1e18', accepted: true },
  { of: 'an exponent of 19', costUsd: '1e19', accepted: false },
  { of: 'an exponent of -18', costUsd: '1e-18', accepted: true },
  { of: 'an exponent of -19', costUsd: '1e-19', accepted: false },
])(
  'USG-276 whether a cost may have $of: $accepted',
  ({ costUsd, accepted }) => {
    const answers = acceptCost({ costUsd });

    expect(answers).toStrictEqual([accepted, accepted]);
  },
);

test.each([
  { costUsd: 'abc' },
  { costUsd: '1e' },
  { costUsd: '' },
  { costUsd: '-1' },
  { costUsd: 0.01 },
])('USG-41 USG-269 "$costUsd" is no exact decimal cost', ({ costUsd }) => {
  const answers = acceptCost({ costUsd });

  expect(answers).toStrictEqual([false, false]);
});

test('USG-148 a settlement always states a cost, also without an identity', () => {
  const unnamed = acceptOutcome({ effectId: null });
  const unpriced = acceptOutcome({ costUsd: undefined });

  expect([unnamed, unpriced]).toStrictEqual([true, false]);
});

test.each([{ kind: 'charged' }, { kind: 'not_charged' }, { kind: 'unknown' }])(
  'USG-148 a settlement cannot say $kind instead of a cost',
  ({ kind }) => {
    const accepted = acceptOutcome({ kind });

    expect(accepted).toBe(false);
  },
);

test('USG-147 the basis of a cost is reported or estimated, or not said', () => {
  const bases = ['reported', 'estimated', undefined, 'guessed'];

  const accepted = bases.map((basis) => acceptOutcome({ basis }));

  expect(accepted).toStrictEqual([true, true, true, false]);
});

test.each([{ extra: 'prompt' }, { extra: 'response' }, { extra: 'apiKey' }])(
  'USG-40 a settlement or a correction is accepted, and refused with a field $extra',
  ({ extra }) => {
    const plain = acceptCost({});
    const extended = acceptCost({ [extra]: 'text' });

    expect(plain).toStrictEqual([true, true]);
    expect(extended).toStrictEqual([false, false]);
  },
);

test('USG-46 a charge identity has 1 to 256 UTF-8 bytes', () => {
  const texts = ['é'.repeat(128), 'é'.repeat(129), ''];

  const accepted = texts.map((effectId) => [
    acceptOutcome({ effectId }),
    effectInput.safeParse({ attemptId: ID, effectId }).success,
  ]);

  expect(accepted).toStrictEqual([
    [true, true],
    [false, false],
    [false, false],
  ]);
});

test.each([
  { limit: 0, accepted: false },
  { limit: 1, accepted: true },
  { limit: 100, accepted: true },
  { limit: 101, accepted: false },
  { limit: 1.5, accepted: false },
])(
  'USG-73 whether a claim may take $limit attempts: $accepted',
  ({ limit, accepted }) => {
    const answer = acceptClaim({ limit });

    expect(answer).toBe(accepted);
  },
);

test.each([
  { claimSeconds: 0, accepted: false },
  { claimSeconds: 1, accepted: true },
  { claimSeconds: 3600, accepted: true },
  { claimSeconds: 3601, accepted: false },
])(
  'USG-173 whether a claim may last $claimSeconds seconds: $accepted',
  ({ claimSeconds, accepted }) => {
    const answer = acceptClaim({ claimSeconds });

    expect(answer).toBe(accepted);
  },
);

test('USG-187 a postponement may say only that the record is another’s', () => {
  const says = [{}, { otherIdentity: true }, { otherIdentity: false }];

  const accepted = says.map(
    (changes) => postponeInput.safeParse({ attemptId: ID, ...changes }).success,
  );

  expect(accepted).toStrictEqual([true, true, false]);
});
