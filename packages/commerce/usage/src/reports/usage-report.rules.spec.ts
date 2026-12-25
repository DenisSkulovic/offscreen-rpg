import { expect, test } from 'vitest';
import type {
  AllocationMoney,
  Route,
} from '../allowance/meters/meter.rules.js';
import {
  sortByRoute,
  toModeTotals,
  toProvisional,
  totalAllocations,
} from './usage-report.rules.js';
import type { TotalRows } from './usage-report.rules.js';

function makeMoney(changes: Partial<AllocationMoney>): AllocationMoney {
  return {
    capMicrousd: 500n,
    settledMicrousd: 0n,
    reservedMicrousd: 0n,
    ...changes,
  };
}

function makeRoute(source: string, provider: string, item: string): Route {
  return { source, provider, item };
}

/** The live totals of `account-1`, beside those of its scripted mode and of another account. */
function makeTotalRows(): TotalRows {
  const own = { accountId: 'account-1', mode: 'live' } as const;
  const scripted = { accountId: 'account-1', mode: 'scripted' } as const;
  const other = { accountId: 'account-2', mode: 'live' } as const;
  return {
    allowances: [
      { ...other, amountMicrousd: 1n },
      { ...scripted, amountMicrousd: 2n },
      { ...own, amountMicrousd: 5000n },
    ],
    spent: [
      { ...other, settledMicrousd: 3n },
      { ...scripted, settledMicrousd: 4n },
      { ...own, settledMicrousd: 250n },
    ],
    provisional: [
      { ...other, microusd: '5' },
      { ...scripted, microusd: '6' },
      { ...own, microusd: '40' },
    ],
  };
}

test.each([
  { closed: false, unreservedMicrousd: 1076n, heldMicrousd: 1376n },
  { closed: true, unreservedMicrousd: 0n, heldMicrousd: 300n },
])(
  'USG-42 USG-211 the totals of an operation, closed: $closed, are what its allocations settled, reserved, leave unreserved and hold',
  ({ closed, unreservedMicrousd, heldMicrousd }) => {
    const totals = totalAllocations(closed, [
      makeMoney({
        capMicrousd: 1000n,
        settledMicrousd: 124n,
        reservedMicrousd: 300n,
      }),
      makeMoney({}),
    ]);

    expect(totals).toStrictEqual({
      settledMicrousd: 124n,
      reservedMicrousd: 300n,
      unreservedMicrousd,
      heldMicrousd,
    });
  },
);

test('USG-42 USG-160 USG-211 an overrun allocation leaves nothing and takes nothing from another', () => {
  const totals = totalAllocations(false, [
    makeMoney({ capMicrousd: 100n, settledMicrousd: 1500n }),
    makeMoney({}),
  ]);

  expect(totals).toStrictEqual({
    settledMicrousd: 1500n,
    reservedMicrousd: 0n,
    unreservedMicrousd: 500n,
    heldMicrousd: 500n,
  });
});

test('USG-35 allocations are shown in route order, whatever order they were read in', () => {
  const image = makeRoute('image', 'openrouter', 'a');
  const fal = makeRoute('llm', 'fal', 'b');
  const first = makeRoute('llm', 'openrouter', 'a');
  const second = makeRoute('llm', 'openrouter', 'b');

  const sorted = sortByRoute([second, first, fal, image]);

  expect(sorted).toStrictEqual([image, fal, first, second]);
});

test.each([
  {
    accountId: 'account-1',
    totals: {
      allowanceMicrousd: 5000n,
      spentMicrousd: 250n,
      provisionalMicrousd: 40n,
    },
  },
  {
    accountId: 'account-3',
    totals: {
      allowanceMicrousd: null,
      spentMicrousd: 0n,
      provisionalMicrousd: 0n,
    },
  },
])(
  'USG-226 $accountId is listed with the allowance, the settled and the provisional money of its own mode, or with none',
  ({ accountId, totals }) => {
    expect(toModeTotals(makeTotalRows(), accountId, 'live')).toStrictEqual(
      totals,
    );
  },
);

test.each([
  { accountId: 'account-1', mode: 'live', microusd: 40n },
  { accountId: 'account-1', mode: 'scripted', microusd: 6n },
  { accountId: 'account-2', mode: 'scripted', microusd: 0n },
] as const)(
  'USG-219 what is provisional of $accountId in $mode is its own sum there',
  ({ accountId, mode, microusd }) => {
    const { provisional } = makeTotalRows();

    expect(toProvisional(provisional, accountId, mode)).toBe(microusd);
  },
);
