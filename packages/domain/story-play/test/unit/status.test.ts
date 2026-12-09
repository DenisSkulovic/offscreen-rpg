import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableName, type SQL, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  readLaunchStatus,
  readOperationStatus,
  type StatusDeps,
} from '../../src/commands/status.js';
import {
  signQuote,
  type QuoteKeyRing,
} from '../../src/commands/quote-token.js';

const ACTOR = { userId: 'user-1' };
const LAUNCH = '11111111-1111-4111-8111-111111111111';
const STORY = '22222222-2222-4222-8222-222222222222';
const ADMISSION = '33333333-3333-4333-8333-333333333333';
const OPENING = '44444444-4444-4444-8444-444444444444';
const ATTEMPT = '55555555-5555-4555-8555-555555555555';
const FOUNDATION = '66666666-6666-4666-8666-666666666666';
const PASSAGE = '77777777-7777-4777-8777-777777777777';
const ACCOUNT = '88888888-8888-4888-8888-888888888888';
const SEND = '99999999-9999-4999-8999-999999999999';
const AT = '2026-01-01 10:00:00+00';
const EXPIRES = '2030-01-01T00:00:00.000Z';

const KEYS: QuoteKeyRing = {
  current: { kid: 'k1', key: Buffer.alloc(32, 7) },
  previous: [],
};

const token = (
  over: { actorId?: string; commandKey?: string; keys?: QuoteKeyRing } = {},
) =>
  signQuote(over.keys ?? KEYS, {
    v: 1,
    actorId: over.actorId ?? ACTOR.userId,
    commandKey: over.commandKey ?? LAUNCH,
    purpose: 'launch',
    selectionDigest: 'a'.repeat(64),
    phaseCaps: { initialization: '0', opening: '0' },
    priceDigest: null,
    route: null,
    expiresAt: EXPIRES,
  });

const admission = (over: Record<string, unknown> = {}) => ({
  id: ADMISSION,
  purpose: 'initialization',
  openingPolicy: 'continue',
  openingBlock: null as string | null,
  baseSequence: 0,
  createdAt: AT,
  ...over,
});
const attempt = (over: Record<string, unknown> = {}) => ({
  id: ATTEMPT,
  status: 'running',
  startState: 'started',
  startedAt: AT,
  terminalAt: null,
  usageOperationId: OPENING,
  ...over,
});
const foundation = {
  id: FOUNDATION,
  kind: 'foundation',
  sequence: 1,
  attemptId: ATTEMPT,
  offeredIntentions: null,
  createdAt: AT,
};
const passage = {
  id: PASSAGE,
  kind: 'passage',
  sequence: 2,
  attemptId: ATTEMPT,
  offeredIntentions: [],
  createdAt: '2026-01-01 11:00:00+00',
};

interface World {
  /** The receipt kind; absent when there is no receipt. */
  receipt?: string;
  /** A receipt that appears while the command-key lock is awaited. */
  lateReceipt?: boolean;
  reader?: boolean;
  player?: boolean;
  admissions?: ReturnType<typeof admission>[];
  attempts?: ReturnType<typeof attempt>[];
  publications?: (typeof foundation | typeof passage)[];
  /** The answers of the two clock reads. */
  past?: boolean[];
  lockError?: string;
  payerEnabled?: boolean;
  /** The failed attempt's Usage operation; by default closed, settled and this actor's. */
  usage?: {
    actorId?: string;
    purpose?: string;
    open?: boolean;
    attemptState?: string;
    held?: boolean;
    pending?: string;
  };
}

/** Records each lock and read. It has no write, so any write fails the test. */
function fakeDb(world: World = {}) {
  const log: string[] = [];
  const past = [...(world.past ?? [])];
  const admissions = world.admissions ?? [admission()];
  const publications = world.publications ?? [];
  let receipt = world.receipt;
  const rowsOf = (table: string, fields: string[]): unknown[] => {
    switch (table) {
      case 'story_play_command':
        return receipt
          ? [
              {
                kind: receipt,
                storyId: STORY,
                admissionId: ADMISSION,
                attemptId: ATTEMPT,
              },
            ]
          : [];
      case 'usage_account':
        return [
          { id: ACCOUNT, enabled: world.payerEnabled ?? true, revision: 1n },
        ];
      case 'usage_operation':
        return [
          {
            id: OPENING,
            taskNamespace: 'story-play',
            taskId: ATTEMPT,
            laneId: STORY,
            accountId: ACCOUNT,
            actorId: world.usage?.actorId ?? ACTOR.userId,
            purpose: world.usage?.purpose ?? 'initialization',
            closedToNewAt: world.usage?.open ? null : AT,
          },
        ];
      case 'usage_lane':
        return [{ id: STORY, lastResumeRevision: 0n }];
      case 'usage_attempt':
        return [
          {
            id: SEND,
            physicalDispatchKey: 'a'.repeat(64),
            ordinal: 1,
            state: world.usage?.attemptState ?? 'settled',
            reservedMicrousd: 5n,
          },
        ];
      case 'story':
        return [{ managedCollectionId: STORY }];
      case 'story_member':
        return [
          {
            id: ACTOR.userId,
            canRead: world.reader ?? true,
            canPlay: world.player ?? true,
            canAdmin: false,
          },
        ];
      case 'story_play_admission':
        // The slot check selects only an id; the hold read selects policy and block.
        if (fields.join() === 'id') {
          return admissions.filter((row) => row.baseSequence === 1);
        }
        if (fields.join() === 'policy,block') {
          return admissions.map((row) => ({
            policy: row.openingPolicy,
            block: row.openingBlock,
          }));
        }
        return admissions;
      case 'story_play_attempt':
        return world.attempts ?? [attempt()];
      case 'story_publication':
        return fields.includes('sequence')
          ? [...publications].reverse()
          : publications;
      default:
        throw new Error(`unexpected read of ${table}`);
    }
  };
  const tx = {
    select: (selection: Record<string, unknown> = {}) => ({
      from: (table: Table) => {
        const name = getTableName(table);
        log.push(name);
        const chain: Promise<unknown[]> = Object.assign(
          Promise.resolve(rowsOf(name, Object.keys(selection))),
          {
            where: () => chain,
            for: () => chain,
            orderBy: () => chain,
            limit: () => chain,
          },
        );
        return chain;
      },
    }),
    execute: async (statement: SQL) => {
      const { sql } = new PgDialect().sqlToQuery(statement);
      if (sql.includes('from usage_operation o')) {
        return {
          rows: [
            {
              cap: '10',
              open: world.usage?.open ?? false,
              a: '5',
              p: world.usage?.pending ?? '0',
              u: '0',
            },
          ],
        };
      }
      if (sql.includes('from usage_observation')) {
        return {
          rows: world.usage?.held
            ? [
                {
                  attempt_id: SEND,
                  id: SEND,
                  kind: 'conflict',
                  hold: '1',
                  acked: false,
                },
              ]
            : [],
        };
      }
      if (sql.includes('lock_timeout')) {
        log.push('lock timeout');
      } else if (sql.includes('clock_timestamp')) {
        log.push('clock');
        return { rows: [{ past: past.shift() }] };
      } else if (sql.includes('pg_advisory_xact_lock(')) {
        log.push('command lock');
        if (world.lockError) {
          throw new Error('query failed', {
            cause: Object.assign(new Error('lock'), { code: world.lockError }),
          });
        }
        if (world.lateReceipt) {
          receipt = 'launch';
        }
      }
      return { rows: [] };
    },
  };
  const db = {
    ...tx,
    transaction: async (run: (handle: unknown) => Promise<unknown>) => run(tx),
  } as unknown as Parameters<typeof readLaunchStatus>[0];
  return { db, log };
}

const deps = (): StatusDeps => ({ keys: KEYS });

const launchOf = async (world: World) => {
  const result = await readLaunchStatus(
    fakeDb({ receipt: 'launch', ...world }).db,
    deps(),
    ACTOR,
    LAUNCH,
  );
  assert.equal(result.status, 'found');
  return (result as Extract<typeof result, { status: 'found' }>).launch;
};

test('without a receipt or a verifiable token the launch is unknown, unlocked', async () => {
  const rotatedOut: QuoteKeyRing = {
    current: { kid: 'k0', key: Buffer.alloc(32, 9) },
    previous: [],
  };
  for (const quote of [
    undefined,
    'x.k1.y',
    token({ actorId: 'user-2' }),
    token({ commandKey: STORY }),
    token({ keys: rotatedOut }),
  ]) {
    const { db, log } = fakeDb();
    assert.deepEqual(await readLaunchStatus(db, deps(), ACTOR, LAUNCH, quote), {
      status: 'launch_unknown',
    });
    assert.deepEqual(log, ['story_play_command']);
  }
});

test('an unexpired quote answers certainAfter and takes no lock', async () => {
  const { db, log } = fakeDb({ past: [false] });
  assert.deepEqual(await readLaunchStatus(db, deps(), ACTOR, LAUNCH, token()), {
    status: 'launch_unknown',
    certainAfter: EXPIRES,
  });
  assert.deepEqual(log, ['story_play_command', 'clock']);
});

test('absence is proven by lock, then clock, then receipt, in that order', async () => {
  const { db, log } = fakeDb({ past: [true, true] });
  assert.deepEqual(await readLaunchStatus(db, deps(), ACTOR, LAUNCH, token()), {
    status: 'launch_not_admitted',
  });
  assert.deepEqual(log, [
    'story_play_command',
    'clock',
    'lock timeout',
    'command lock',
    'clock',
    'story_play_command',
  ]);
});

test('a lock timeout or an unconfirmed expiry never proves absence', async () => {
  const unknown = { status: 'launch_unknown', certainAfter: EXPIRES };
  for (const world of [
    { past: [true], lockError: '55P03' },
    { past: [true, false] },
  ]) {
    assert.deepEqual(
      await readLaunchStatus(fakeDb(world).db, deps(), ACTOR, LAUNCH, token()),
      unknown,
    );
  }
  await assert.rejects(
    readLaunchStatus(
      fakeDb({ past: [true], lockError: '08006' }).db,
      deps(),
      ACTOR,
      LAUNCH,
      token(),
    ),
  );
});

test('a receipt committed while the lock was awaited is returned', async () => {
  const { db } = fakeDb({ past: [true, true], lateReceipt: true });
  const result = await readLaunchStatus(db, deps(), ACTOR, LAUNCH, token());
  assert.equal(result.status, 'found');
});

test('a receipt that does not answer this read is unknown and reads nothing more', async () => {
  for (const world of [
    { receipt: 'launch', reader: false },
    { receipt: 'decision' },
  ]) {
    const { db, log } = fakeDb(world);
    assert.deepEqual(
      await readLaunchStatus(db, deps(), ACTOR, LAUNCH, token()),
      { status: 'launch_unknown' },
    );
    assert.ok(!log.includes('story_play_admission'));
    assert.ok(!log.includes('clock'));
  }
});

test('the phase follows the durable facts', async () => {
  const opening = admission({
    id: OPENING,
    purpose: 'opening',
    openingPolicy: null,
    baseSequence: 1,
  });
  const cases: [World, string][] = [
    [{ attempts: [attempt({ startState: 'pending' })] }, 'queued'],
    [{}, 'initializing'],
    [{ attempts: [attempt({ status: 'held' })] }, 'held'],
    [{ publications: [foundation] }, 'foundation_ready'],
    [
      { publications: [foundation], admissions: [admission(), opening] },
      'opening',
    ],
    [{ publications: [foundation, passage] }, 'ready'],
  ];
  for (const [world, phase] of cases) {
    assert.equal((await launchOf(world)).phase, phase);
  }
});

test('a ready launch offers the first scene only', async () => {
  const view = await launchOf({ publications: [foundation, passage] });
  assert.deepEqual(view.actions, {
    checkStatus: false,
    openFirstScene: { publicationId: PASSAGE },
  });
  assert.equal(view.firstPublicationId, PASSAGE);
  assert.equal(view.updatedAt, '2026-01-01T11:00:00.000Z');
});

test('opening review is offered to a player on a held or blocked foundation', async () => {
  const published = {
    publications: [foundation],
    attempts: [attempt({ status: 'published' })],
  };
  const blocked = await launchOf({
    ...published,
    admissions: [admission({ openingBlock: 'consent_expired' })],
  });
  assert.equal(blocked.phase, 'funding_hold');
  assert.equal(blocked.safeFailureCode, 'consent_expired');
  assert.deepEqual(blocked.actions.reviewOpeningCost, {
    expectedFoundationId: FOUNDATION,
  });
  const held = [admission({ openingPolicy: 'hold' })];
  assert.ok(
    (await launchOf({ ...published, admissions: held })).actions
      .reviewOpeningCost,
  );
  // The backend advances a `continue` foundation; a reader may not start one.
  for (const world of [{}, { admissions: held, player: false }]) {
    assert.equal(
      (await launchOf({ ...published, ...world })).actions.reviewOpeningCost,
      undefined,
    );
  }
});

test('retry is offered only to a player whose own operation is cleared', async () => {
  const failed = { attempts: [attempt({ status: 'failed_known' })] };
  assert.deepEqual((await launchOf(failed)).actions.retry, {
    admissionId: ADMISSION,
    expectedAttemptId: ATTEMPT,
  });
  const refusals: World[] = [
    { ...failed, player: false },
    { attempts: [attempt({ status: 'held' })] },
    { ...failed, payerEnabled: false },
    // Another participant's operation, then another phase's.
    { ...failed, usage: { actorId: 'user-2' } },
    { ...failed, usage: { purpose: 'continuation' } },
    // A held operation, then one still open, in flight or pending.
    { ...failed, usage: { held: true } },
    { ...failed, usage: { open: true } },
    { ...failed, usage: { attemptState: 'uncertain' } },
    { ...failed, usage: { pending: '5' } },
  ];
  for (const world of refusals) {
    assert.equal((await launchOf(world)).actions.retry, undefined);
  }
});

test('an operation reads its own attempt and proves nothing without its quote', async () => {
  const read = (world: World, storyId = STORY) =>
    readOperationStatus(fakeDb(world).db, ACTOR, storyId, LAUNCH);
  for (const result of [
    await read({}),
    await read({ receipt: 'launch' }),
    await read({ receipt: 'decision', reader: false }),
    await read({ receipt: 'decision' }, ADMISSION),
  ]) {
    assert.deepEqual(result, { status: 'not_available' });
  }

  const failed = await read({
    receipt: 'decision',
    attempts: [attempt({ status: 'failed_known' })],
  });
  assert.equal(failed.status, 'found');
  assert.ok(failed.status === 'found');
  assert.equal(failed.operation.state, 'failed_known');
  assert.deepEqual(failed.operation.actions, {
    checkStatus: false,
    retry: { admissionId: ADMISSION, expectedAttemptId: ATTEMPT },
  });

  const done = await read({
    receipt: 'opening-start',
    attempts: [attempt({ status: 'published' })],
    publications: [passage],
  });
  assert.ok(done.status === 'found');
  assert.equal(done.operation.publicationId, PASSAGE);
});

const commandProof = (commandKey = LAUNCH) => ({
  keys: KEYS,
  quoteToken: signQuote(KEYS, {
    v: 1,
    actorId: ACTOR.userId,
    commandKey,
    purpose: 'decision',
    selectionDigest: 'a'.repeat(64),
    phaseCaps: { continuation: '1' },
    priceDigest: 'b'.repeat(64),
    route: { routeId: 'route', routeVersion: '1' },
    expiresAt: EXPIRES,
  }),
});

test('a command is proven absent by its expired quote, under its key lock', async () => {
  const { db, log } = fakeDb({ past: [true, true] });
  assert.deepEqual(
    await readOperationStatus(db, ACTOR, STORY, LAUNCH, commandProof()),
    { status: 'command_not_admitted' },
  );
  assert.deepEqual(log, [
    'story_play_command',
    'clock',
    'lock timeout',
    'command lock',
    'clock',
    'story_play_command',
  ]);
});

test('a live, foreign or contended command quote proves nothing', async () => {
  const cases: [World, ReturnType<typeof commandProof>][] = [
    [{ past: [false] }, commandProof()],
    [{ past: [true, false] }, commandProof()],
    [{ past: [true], lockError: '55P03' }, commandProof()],
    [{ past: [true, true] }, commandProof(ADMISSION)],
    [{ past: [true, true] }, { keys: KEYS, quoteToken: token() }],
    // A receipt this read may not show is still a receipt.
    [
      { receipt: 'decision', reader: false, past: [true, true] },
      commandProof(),
    ],
  ];
  for (const [world, proof] of cases) {
    assert.deepEqual(
      await readOperationStatus(fakeDb(world).db, ACTOR, STORY, LAUNCH, proof),
      { status: 'not_available' },
    );
  }
});
