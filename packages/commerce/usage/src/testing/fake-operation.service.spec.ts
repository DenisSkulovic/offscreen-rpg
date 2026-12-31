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
    const operations = ['1', '2', '3'].map((n) =>
      buildHeldOperation({
        operationId: `00000000-0000-4000-8000-00000000000${n}`,
        accountId: ACCOUNT,
        deadline,
        attempts: [{ attemptId: n, attemptKey: 'call', state }],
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

    const asked = fake.checkHeadroom({
      userId: 'user-1',
      mode: 'scripted',
      purpose: 'purpose',
      allocations: [{ ...ROUTE, maxMicrousd: 1n }],
    });

    expect(asked).toStrictEqual(answer);
  },
);
