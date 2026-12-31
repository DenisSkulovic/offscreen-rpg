// Specification: what the fake Usage counts as open over time, which its contract cases cannot show:
// they keep every deadline far ahead.
import { expect, test } from 'vitest';
import { buildHeldOperation } from './fake-ledger.mapper.js';
import { FakeLedgerState } from './fake-ledger.state.js';
import { FakeOperationService } from './fake-operation.service.js';

const ACCOUNT = '00000000-0000-4000-8000-0000000000ac';
const NOON = '2026-06-01T12:00:00.000Z';
const ROUTE = { source: 'llm', provider: 'openrouter', item: 'model-a' };
const TOO_MANY = { kind: 'refused', code: 'too_many_open' };

/** What the fake answers at noon to one more scripted opening beside three operations. */
function ask(
  each: Pick<
    Parameters<typeof buildHeldOperation>[0],
    'mode' | 'deadline' | 'attempts'
  >,
) {
  const operations = ['1', '2', '3'].map((n) =>
    buildHeldOperation({
      operationId: `00000000-0000-4000-8000-00000000000${n}`,
      accountId: ACCOUNT,
      ...each,
    }),
  );
  const fake = new FakeOperationService(
    new FakeLedgerState(
      {
        accounts: [{ userId: 'user-1', accountId: ACCOUNT }],
        operations,
        frozen: false,
      },
      () => new Date(NOON),
      () => ACCOUNT,
    ),
  );
  return fake.checkHeadroom({
    userId: 'user-1',
    mode: 'scripted',
    purpose: 'purpose',
    allocations: [{ ...ROUTE, maxMicrousd: 1n }],
  });
}

test('USG-234 USG-290 the fake counts the operations of the asked mode alone', () => {
  const deadline = '2026-06-01T13:00:00.000Z';
  expect(ask({ mode: 'scripted', deadline })).toStrictEqual(TOO_MANY);
  expect(ask({ mode: 'live', deadline })).toStrictEqual({ kind: 'ok' });
});

test.each([
  { deadline: NOON, state: 'settled', answer: { kind: 'ok' } },
  {
    deadline: '2026-06-01T11:30:00.000Z',
    state: 'authorized',
    answer: TOO_MANY,
  },
  {
    deadline: '2026-06-01T11:00:00.000Z',
    state: 'authorized',
    answer: { kind: 'ok' },
  },
] as const)(
  'USG-234 USG-288 at noon the fake answers three operations due at $deadline with a $state call as $answer.kind',
  ({ deadline, state, answer }) => {
    const asked = ask({
      deadline,
      attempts: [{ attemptId: 'sent', attemptKey: 'call', state }],
    });

    expect(asked).toStrictEqual(answer);
  },
);
