// Specification: whether an operation may open and which windows it joins (USG-8 to USG-13, USG-62,
// USG-64), decided from plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  admissionRefusal,
  applicableLimits,
  type CountedLimit,
} from '../../src/limits/limit.rules.js';
import {
  replayedOpening,
  windowsToJoin,
} from '../../src/operations/operation.rules.js';
import { OperationRepository } from '../../src/operations/operation.repository.js';
import { OperationService } from '../../src/operations/operation.service.js';
import { denied } from '../../src/transaction/refusal.rules.js';
import { MeterRepository } from '../../src/meters/meter.repository.js';
import { financeTransaction } from '../fixtures/funded.js';
import { LOCK } from '../fixtures/scripted-ledger.js';
import { openInput } from '../../src/operations/operation.schema.js';
import { LIMIT_ACCOUNT as ACCOUNT, limitRow } from '../fixtures/limit-row.js';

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
/** The refusal of 400 for each of two text models and 300 for images, given each limit's room. */
const refusalOf = (
  room: readonly (readonly [Parameters<typeof limitRow>[0], bigint])[],
) => {
  const limits = room.map(([values, left]) => counted(limitRow(values), left));
  return admissionRefusal({
    activeLimits: limits.map(({ limit }) => limit),
    counted: limits,
    allocations: [alloc(TEXT, 400n), alloc(LARGE, 400n), alloc(IMAGE, 300n)],
  });
};

test('USG-10 without an allowance nothing opens, whatever other limits there are', () => {
  const ample = 1_000_000n;
  assert.equal(refusalOf([[{}, ample]]), undefined);
  // A used up limit of a route the operation does not ask for refuses nothing.
  assert.equal(
    refusalOf([
      [{}, ample],
      [{ source: 'voice' }, 0n],
    ]),
    undefined,
  );
  for (const other of [
    { accountId: null },
    { window: 'month' },
    { source: 'llm' },
    { provider: 'openrouter' },
    TEXT,
  ] as const) {
    assert.equal(refusalOf([[other, ample]]), 'account_limit_exceeded');
  }
  assert.equal(refusalOf([]), 'account_limit_exceeded');
});

test('USG-9 allocations that share a scope add up against its limit', () => {
  for (const [scope, demanded] of [
    [{}, 1_100n],
    [{ source: 'llm' }, 800n],
    [{ provider: 'openrouter' }, 1_100n],
    [{ source: 'llm', provider: 'openrouter' }, 800n],
    [LARGE, 400n],
  ] as const) {
    const limit = { ...scope, window: 'day' } as const;
    const ask = (room: bigint) =>
      refusalOf([
        [{}, 1_100n],
        [limit, room],
      ]);
    assert.equal(ask(demanded), undefined);
    assert.equal(ask(demanded - 1n), 'account_limit_exceeded');
  }
});

test('USG-10 the account’s limits refuse before the platform’s', () => {
  const platform = { accountId: null } as const;
  const ask = (account: bigint, room: bigint) =>
    refusalOf([
      [platform, room],
      [{}, account],
    ]);
  assert.equal(ask(1_100n, 1_100n), undefined);
  assert.equal(ask(1_100n, 1_099n), 'platform_limit_exceeded');
  assert.equal(ask(1_099n, 1_099n), 'account_limit_exceeded');
});

test('USG-8 a limit lowered below what it counts refuses the smallest opening', () => {
  const refusal = admissionRefusal({
    activeLimits: [allowance],
    counted: [counted(allowance, -500n)],
    allocations: [alloc(TEXT, 1n)],
  });
  assert.equal(refusal, 'account_limit_exceeded');
});

test('USG-13 USG-70 a payer that cannot spend is refused before any limit', async () => {
  for (const payer of ['payer_missing', 'frozen'] as const) {
    const operations = new OperationService(
      new OperationRepository(new MeterRepository()),
      { readSpendingRefusal: () => Promise.resolve(payer) },
      { checkFit: () => Promise.reject(new Error('a limit was looked at')) },
      { readTime: () => Promise.resolve('2026-12-22T10:00:00.000000Z') },
    );
    const answer = await financeTransaction(
      scriptedDatabase([...LOCK]).db,
      (tx, fin) =>
        operations.checkHeadroom(tx, fin, {
          accountId: ACCOUNT,
          mode: 'scripted',
          allocations: [alloc(TEXT, 1n)],
        }),
    );
    assert.ok(answer.status === 'committed');
    assert.deepEqual(answer.value, denied(payer));
  }
});

test('USG-62 the limits of exactly the five scopes of a route apply to it', () => {
  const applies = [
    {},
    { source: 'llm' },
    { provider: 'openrouter' },
    { source: 'llm', provider: 'openrouter' },
    TEXT,
  ].map(limitRow);
  const others = [
    { source: 'image' },
    { provider: 'fal' },
    { source: 'image', provider: 'openrouter' },
    LARGE,
    { ...TEXT, provider: 'fal' },
  ].map(limitRow);
  assert.deepEqual(
    applicableLimits([...others, ...applies], [alloc(TEXT, 1n)]),
    applies,
  );
});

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
