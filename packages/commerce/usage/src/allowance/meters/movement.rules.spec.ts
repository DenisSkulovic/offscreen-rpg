import { expect, test } from 'vitest';
import { buildScopeKey } from './meter.rules.js';
import { addUpGains } from './movement.rules.js';
import type { Movement } from './movement.rules.js';

const ROUTE = { source: 'llm', provider: 'openrouter', item: 'model' };
const IMAGE = { source: 'image', provider: 'fal', item: 'model' };
const WIDEST = '\u001F\u001F';

function makeMovement({
  route = ROUTE,
  settled = 100n,
  ...op
}: Partial<Omit<Movement, 'op'> & Movement['op']> = {}): Movement {
  return {
    route,
    settled,
    op: {
      id: 'operation-1',
      mode: 'scripted',
      accountId: 'account-1',
      openedDay: '2026-06-01',
      ...op,
    },
  };
}

/** What each total gains, as `payer mode scope day: money`. */
function describeGains(movements: readonly Movement[]): readonly string[] {
  return addUpGains(movements).map(
    ({ accountId, mode, scope, day, settled }) =>
      `${accountId ?? 'platform'} ${mode} ${buildScopeKey(scope).replaceAll('\u001F', '/')} ${day}: ${String(settled)}`,
  );
}

test('USG-38 USG-241 a settled cost counts whole in all five scopes of its route, for the platform and for the account', () => {
  const gains = describeGains([makeMovement()]);

  expect(gains).toStrictEqual(
    ['platform', 'account-1'].flatMap((payer) => [
      `${payer} scripted // 2026-06-01: 100`,
      `${payer} scripted /openrouter/ 2026-06-01: 100`,
      `${payer} scripted llm// 2026-06-01: 100`,
      `${payer} scripted llm/openrouter/ 2026-06-01: 100`,
      `${payer} scripted llm/openrouter/model 2026-06-01: 100`,
    ]),
  );
});

test('USG-178 USG-321 what several calls settled is added up once for each total and day, with a correction downwards', () => {
  const gains = addUpGains([
    makeMovement(),
    makeMovement({ route: IMAGE, settled: 30n }),
    makeMovement({ settled: -50n }),
    makeMovement({ settled: 7n, openedDay: '2026-05-31' }),
  ]);

  const widest = gains.filter(({ scope }) => buildScopeKey(scope) === WIDEST);
  expect(
    widest.map(({ accountId, day, settled }) => ({ accountId, day, settled })),
  ).toStrictEqual([
    { accountId: null, day: '2026-05-31', settled: 7n },
    { accountId: null, day: '2026-06-01', settled: 80n },
    { accountId: 'account-1', day: '2026-05-31', settled: 7n },
    { accountId: 'account-1', day: '2026-06-01', settled: 80n },
  ]);
});

test('USG-321 the totals have one order, whatever the order of the settlements, and the platform’s come first', () => {
  const movements = [
    makeMovement({ accountId: 'account-2' }),
    makeMovement({ route: IMAGE }),
    makeMovement({ mode: 'live' }),
  ];

  const gains = describeGains(movements);

  expect(describeGains(movements.toReversed())).toStrictEqual(gains);
  expect([
    ...new Set(gains.map((gain) => gain.split(' ', 2).join(' '))),
  ]).toStrictEqual([
    'platform live',
    'platform scripted',
    'account-1 live',
    'account-1 scripted',
    'account-2 scripted',
  ]);
});
