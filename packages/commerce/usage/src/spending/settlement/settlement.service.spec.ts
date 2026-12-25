import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import {
  AT,
  ATTEMPT_UPDATE,
  CLOCK_READ,
  makeAttemptLock,
  makeSettledMoves,
} from '../../../test/fixtures/scripted-ledger.js';
import {
  ESTIMATE,
  makeAllocationWrite,
  makeAttemptWrite,
  makeBookedWrite,
  makeBooking,
  MISSING,
  RESERVED,
  UNSETTLED,
  makeDue,
  makeDueRead,
  makeEffectRead,
  makeEntry,
  makeLosingBooking,
  makeReportReads,
  makeSettling,
  SENT,
} from '../../../test/fixtures/settlement-statements.js';
import {
  callSettlement,
  makeSettlementParts,
  openLedger,
} from '../../../test/fixtures/spending-calls.js';
import { afterLock, underLock } from '../../../test/fixtures/under-lock.js';
import { SettlementService } from './settlement.service.js';

const TOKENS = '{"input":12}';
const PRICES = '{"input":150}';
const COUNTED = { measurements: { input: 12 }, priceList: { input: 150 } };
const IGNORED = ['report_ignored'];
const NOT_THERE = { kind: 'refused', code: 'attempt_missing' } as const;
const NOT_SENT = { kind: 'refused', code: 'not_authorized' } as const;
const NOT_SETTLED = { kind: 'refused', code: 'not_settled' } as const;
const REPORTED = { ...ESTIMATE, cost_basis: 'reported' };

function setup(script: readonly ExpectedStatement[] = []) {
  const { db, ...ledger } = openLedger(script);
  const service = new SettlementService(...makeSettlementParts());
  return {
    ...ledger,
    settlementService: callSettlement({ service, db, lock: underLock }),
    afterItsLock: callSettlement({ service, db, lock: afterLock }),
  };
}

test.each([
  { costUsd: '0.0001504', settled: 151n, held: -151n },
  { costUsd: '0', settled: 0n, held: 0n },
  { costUsd: '0', operation: { closed_at: AT }, settled: 0n, held: -200n },
  { costUsd: '0.0003', settled: 300n, held: -300n, warnings: ['overrun'] },
  { costUsd: '0.002', settled: 2000n, held: -900n, warnings: ['overrun'] },
  {
    costUsd: '0.00015',
    operation: { closed_at: AT, expired: true },
    settled: 150n,
    held: -200n,
  },
  {
    costUsd: '0.00015',
    effect: 'claimed' as const,
    effect_id: null,
    settled: 150n,
    held: -150n,
    warnings: ['effect_claimed'],
  },
])(
  'USG-22 USG-25 USG-26 USG-147 USG-149 USG-150 USG-154 USG-155 USG-160 USG-161 USG-168 a charge of $costUsd in the operation $operation is booked in full, with its identity unless that is $effect, and gives back at most what was held',
  async ({
    costUsd,
    operation,
    effect,
    effect_id = 'gen-1',
    settled,
    held,
    warnings = [],
  }) => {
    const { settlementService, writes, moves } = setup(
      makeSettling(SENT, operation, effect),
    );

    const answer = await settlementService.settleAttempt({ costUsd });

    expect(answer).toStrictEqual({ kind: 'settled', warnings });
    expect(writes()).toStrictEqual([
      makeBookedWrite({ effect_id, cost_usd: costUsd, cost_microusd: settled }),
      makeAllocationWrite({
        settled_microusd: 100n + settled,
        reserved_microusd: 0n,
      }),
      makeEntry({ effect_id, delta_microusd: settled, cost_usd: costUsd }),
    ]);
    expect(moves()).toStrictEqual(makeSettledMoves({ settled, held }));
  },
);

test.each([
  {
    report: { basis: 'estimated' as const, ...COUNTED },
    attempt: SENT,
    settled: 150n,
    written: {
      cost_basis: 'estimated',
      measurements: TOKENS,
      reconcile_after: 'now()',
    },
    entry: { basis: 'estimated', measurements: TOKENS, price_list: PRICES },
  },
  {
    report: { effectId: null },
    attempt: { ...SENT, effect_id: 'gen-0' },
    settled: 150n,
    written: { effect_id: 'gen-0' },
    entry: { effect_id: null },
  },
  {
    report: COUNTED,
    attempt: { ...ESTIMATE, effect_id: null },
    settled: 50n,
    written: {
      effect_id: 'gen-1',
      cost_usd: '0.00015',
      cost_microusd: 150n,
      cost_basis: 'reported',
      measurements: TOKENS,
      reconcile_after: null,
    },
    entry: { seq: 2, measurements: TOKENS, price_list: PRICES },
  },
])(
  'USG-29 USG-68 USG-147 USG-151 USG-153 USG-165 USG-166 USG-169 USG-170 USG-249 the report $report on the attempt $attempt is recorded with it and in its settlement record',
  async ({ report, attempt, settled, written, entry }) => {
    const { settlementService, writes, moves } = setup([
      makeAttemptLock(attempt),
      { ...makeEffectRead('free'), optional: true },
      ...makeBooking(),
    ]);

    const answer = await settlementService.settleAttempt(report);

    expect(answer).toStrictEqual({ kind: 'settled', warnings: [] });
    expect(writes()).toMatchObject([
      makeAttemptWrite(written),
      makeAllocationWrite({ settled_microusd: 100n + settled }),
      { row: { ...entry, delta_microusd: settled } },
    ]);
    expect(moves()).toStrictEqual(
      makeSettledMoves({ settled, held: -settled }),
    );
  },
);

test.each([
  { costUsd: '0.00015', to: 150n, by: 50n, held: -50n },
  {
    costUsd: '0.00004',
    counted: { measurements: { input: 12 } },
    kept: { measurements: TOKENS },
    to: 40n,
    by: -60n,
    held: 60n,
  },
  {
    costUsd: '0.0003',
    operation: { closed_at: AT, expired: true },
    to: 300n,
    by: 200n,
    held: 0n,
  },
])(
  'USG-74 USG-176 USG-177 USG-178 USG-179 USG-180 USG-181 USG-182 USG-249 a reported $costUsd with $counted replaces the estimate of 0.0001 in the operation $operation and moves every total by the difference',
  async ({ costUsd, counted, kept, operation, to, by, held }) => {
    const { settlementService, writes, moves } = setup([
      makeAttemptLock(ESTIMATE),
      ...makeBooking(operation),
    ]);

    const answer = await settlementService.correctAttempt({
      costUsd,
      ...counted,
    });

    expect(answer).toStrictEqual({
      kind: 'corrected',
      costMicrousd: to,
      deltaMicrousd: by,
    });
    // Without measurements the attempt's own are left as they are.
    expect(writes()).toStrictEqual([
      makeAttemptWrite({
        effect_id: 'gen-1',
        cost_usd: costUsd,
        cost_microusd: to,
        cost_basis: 'reported',
        reconcile_after: null,
        ...kept,
      }),
      makeAllocationWrite({ settled_microusd: 100n + by }),
      makeEntry({ seq: 2, delta_microusd: by, cost_usd: costUsd, ...kept }),
    ]);
    expect(moves()).toStrictEqual(makeSettledMoves({ settled: by, held }));
  },
);

test.each([
  {
    attempt: { effect_id: null },
    asked: { basis: 'estimated' as const },
    script: [ATTEMPT_UPDATE],
    written: [
      makeAttemptWrite({ effect_id: 'gen-1', reconcile_after: 'now()' }),
    ],
  },
  { attempt: REPORTED, asked: { costUsd: '0.0001' } },
  { attempt: REPORTED, asked: { costUsd: '0.0002' }, warnings: IGNORED },
  { attempt: { effect_id: 'gen-0' }, asked: {}, warnings: IGNORED },
])(
  'USG-27 USG-163 USG-164 USG-167 the report $asked on the settled attempt $attempt gives it at most the identity it lacks, whose record is then read',
  async ({ attempt, asked, script = [], written = [], warnings = [] }) => {
    const { settlementService, writes } = setup([
      ...makeReportReads({ ...ESTIMATE, ...attempt }),
      ...script,
    ]);

    const answer = await settlementService.settleAttempt(asked);

    expect(answer).toStrictEqual({ kind: 'settled', warnings });
    expect(writes()).toStrictEqual(written);
  },
);

test('USG-24 USG-156 USG-157 the identity named for a call replaces an earlier one and moves no money', async () => {
  const { settlementService, writes } = setup([
    ...makeReportReads({ ...SENT, effect_id: 'gen-0' }),
    ATTEMPT_UPDATE,
  ]);

  const answer = await settlementService.recordEffect();

  expect(answer).toStrictEqual({ kind: 'recorded' });
  expect(writes()).toStrictEqual([makeAttemptWrite({ effect_id: 'gen-1' })]);
});

test.each([
  { method: 'recordEffect', reads: MISSING, expected: NOT_THERE },
  { method: 'settleAttempt', reads: MISSING, expected: NOT_THERE },
  { method: 'correctAttempt', reads: MISSING, expected: NOT_THERE },
  { method: 'postponeReconciliation', reads: MISSING, expected: NOT_THERE },
  { method: 'recordEffect', reads: RESERVED, expected: NOT_SENT },
  { method: 'settleAttempt', reads: RESERVED, expected: NOT_SENT },
  { method: 'correctAttempt', reads: UNSETTLED, expected: NOT_SETTLED },
  { method: 'postponeReconciliation', reads: UNSETTLED, expected: NOT_SETTLED },
  {
    method: 'recordEffect',
    reads: makeReportReads(SENT, 'claimed'),
    expected: { kind: 'claimed' },
  },
  {
    method: 'claimReconciliations',
    reads: [makeDueRead([])],
    expected: { kind: 'claimed', attempts: [] },
  },
  {
    method: 'correctAttempt',
    reads: [makeAttemptLock({ ...REPORTED, cost_usd: '0.00015' })],
    expected: { kind: 'existing' },
  },
  {
    method: 'correctAttempt',
    reads: [makeAttemptLock(REPORTED)],
    expected: { kind: 'conflict' },
  },
  {
    method: 'postponeReconciliation',
    reads: [
      makeAttemptLock({ ...ESTIMATE, reconcile_after: null }),
      CLOCK_READ,
    ],
    expected: { kind: 'ended' },
  },
] as const)(
  'USG-28 USG-73 USG-158 USG-159 USG-183 USG-184 USG-185 USG-188 USG-189 USG-273 $method answered $expected writes nothing',
  async ({ method, reads, expected }) => {
    const { settlementService, writes } = setup(reads);

    const answer = await settlementService[method]();

    expect(answer).toStrictEqual(expected);
    expect(writes()).toStrictEqual([]);
  },
);

test.each([
  { attempt: SENT, lost: 'operation', message: 'without its operation' },
  { attempt: SENT, lost: 'allocation', message: 'without its allocation' },
  { attempt: SENT, lost: 'update', message: 'allocation was not updated' },
  { attempt: ESTIMATE, lost: 'correction', message: 'operation or allocation' },
] as const)(
  'USG-260 a settlement whose $lost is lost is a defect, and its transaction is rolled back',
  async ({ attempt, lost, message }) => {
    const { settlementService, lastStatement } = setup([
      ...makeReportReads(attempt),
      ...makeLosingBooking(lost),
    ]);

    const settlement = settlementService.settleAttempt();

    await expect(settlement).rejects.toThrow(message);
    expect(lastStatement()).toBe('rollback');
  },
);

test('USG-73 USG-172 USG-173 USG-175 a claim answers at most the asked number of due reads, the longest due first, and only moves them ahead', async () => {
  const { settlementService, writes } = setup([
    makeDueRead(['attempt-1', 'attempt-2']),
    ATTEMPT_UPDATE,
  ]);

  const answer = await settlementService.claimReconciliations();

  expect(answer).toStrictEqual({
    kind: 'claimed',
    attempts: [makeDue('attempt-1'), makeDue('attempt-2')],
  });
  expect(writes()).toStrictEqual([
    makeAttemptWrite({
      id: ['attempt-1', 'attempt-2'],
      reconcile_after: 'now() + make_interval(secs => 60)',
    }),
  ]);
});

test.each([
  {
    expected: { kind: 'postponed', readAfter: '2026-12-22T11:00:00.000Z' },
    reconcile_after: '2026-12-22T11:00:00.000Z',
  },
  {
    asked: { otherIdentity: true as const },
    expected: { kind: 'ended' },
    reconcile_after: null,
  },
])(
  'USG-75 USG-187 at 10:00 the read $asked of an attempt that ended at 9:00 is $expected.kind',
  async ({ asked, expected, reconcile_after }) => {
    const { settlementService, writes } = setup([
      makeAttemptLock(ESTIMATE),
      CLOCK_READ,
      ATTEMPT_UPDATE,
    ]);

    const answer = await settlementService.postponeReconciliation(asked);

    expect(answer).toStrictEqual(expected);
    expect(writes()).toStrictEqual([makeAttemptWrite({ reconcile_after })]);
  },
);

test('USG-46 USG-269 input that is not valid is refused before anything is asked', async () => {
  const { settlementService, queries } = setup();

  const answers = [
    await settlementService.recordEffect({ effectId: '' }),
    await settlementService.settleAttempt({ costUsd: 'not money' }),
    await settlementService.claimReconciliations({ limit: 0 }),
    await settlementService.correctAttempt({ attemptId: 'not-an-id' }),
    await settlementService.postponeReconciliation({ attemptId: 'not-an-id' }),
  ];

  const invalid = { kind: 'refused', code: 'invalid_input' };
  expect(answers).toStrictEqual([invalid, invalid, invalid, invalid, invalid]);
  expect(queries()).toStrictEqual([]);
});

test.each([
  { method: 'recordEffect' },
  { method: 'settleAttempt' },
  { method: 'claimReconciliations' },
  { method: 'correctAttempt' },
  { method: 'postponeReconciliation' },
] as const)(
  'USG-44 $method outside its finance transaction is a defect and asks nothing',
  async ({ method }) => {
    const { afterItsLock, queries } = setup();

    const call = afterItsLock[method]();

    await expect(call).rejects.toThrow('outside its financeTransaction');
    expect(queries()).toStrictEqual([]);
  },
);
