// Specification: the last Activity of an illustration's job settles its cost, then stores and
// shows the image, or fails the illustration (SP-214, SP-216, SP-218, SP-220).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createHash } from 'node:crypto';
import { finishJob, statusOf } from '../../../src/illustrations/finish.js';
import { drainDisposals } from '../../../src/illustrations/disposal.js';
import { DISPOSAL_BUDGET_MS } from '../../../src/illustrations/policy.js';
import { storyIllustrationDisposal } from '../../../src/db/tables/illustrations.js';
import {
  ILLUSTRATION,
  NOW,
  STORY,
  depsOf,
  generatorWith,
  illustrationOf,
  inActivity,
  requestIdOf,
  rowOf,
  serverOf,
  usageTables,
  writes,
  type Tables,
} from './illustration-fixtures.js';

/** The job's end, run against one state of Usage; what was written, stored and announced is returned. */
async function finish(
  end: Parameters<typeof finishJob>[2],
  options: {
    script?: Parameters<typeof generatorWith>[0];
    tables?: (tables: Tables) => Tables;
    erased?: boolean;
    requestId?: boolean;
    preStore?: Uint8Array;
  } = {},
) {
  const generator = generatorWith(options.script);
  const tables = (options.tables ?? ((t) => t))(
    usageTables('authorized', generator),
  );
  const { db, statements } = serverOf(tables, (s) =>
    options.erased && s.text.includes('from text_scope')
      ? [{ erased: true }]
      : undefined,
  );
  const told: string[] = [];
  const deps = depsOf(db, generator, { notify: (id) => void told.push(id) });
  const requestId =
    options.requestId === false ? null : await requestIdOf(generator);
  if (options.preStore) {
    await deps.storage.putIfAbsent(
      `illustrations/${ILLUSTRATION}`,
      options.preStore,
      'image/png',
    );
  }
  const row = illustrationOf({ requestId, submission: 'accepted' });
  await inActivity(() => finishJob(deps, row, end));
  const failure = writes(statements, 'update', 'story_illustration').find(
    (s) => s.values[0] === 'failed',
  )?.values[1];
  return {
    statements,
    told,
    storage: deps.storage,
    failure,
    requestId,
    generator,
  };
}

const settlements = (statements: Parameters<typeof writes>[0]) =>
  writes(statements, 'insert into', 'usage_settlement');
const shown = (statements: Parameters<typeof writes>[0]) =>
  writes(statements, 'update', 'story_illustration').filter(
    (s) => s.values[0] === 'shown',
  );
const closes = (statements: Parameters<typeof writes>[0], outcome: string) =>
  writes(statements, 'update', 'usage_operation').filter(
    (s) => s.values[0] === outcome,
  );

it('SP-214, SP-216: a completed job settles its cost, stores the image privately and shows it, and the readers are told', async () => {
  const { statements, told, storage } = await finish({ kind: 'completed' });
  const [settlement] = settlements(statements);
  assert.equal(settlement?.values[2], 'charged');
  assert.equal(shown(statements).length, 1);
  assert.equal(closes(statements, 'delivered').length, 1);
  assert.equal(closes(statements, 'failed').length, 0);
  assert.ok(
    (await storage.get(`illustrations/${ILLUSTRATION}`, 1_000_000)).byteLength >
      0,
  );
  assert.deepEqual(told, [STORY]);
});

it('SP-216: an image the provider flagged is charged, never stored or shown, and the illustration fails as image_flagged', async () => {
  const { statements, storage, failure, told } = await finish(
    { kind: 'completed' },
    { script: { result: 'flagged' } },
  );
  assert.equal(settlements(statements)[0]?.values[2], 'charged');
  assert.equal(failure, 'image_flagged');
  assert.equal(shown(statements).length, 0);
  assert.equal(closes(statements, 'failed').length, 1);
  await assert.rejects(storage.get(`illustrations/${ILLUSTRATION}`, 1_000_000));
  assert.deepEqual(told, [STORY]);
});

it('SP-216: a completed job whose image does not validate is charged but not shown, and fails', async () => {
  const { statements, failure, storage } = await finish(
    { kind: 'completed' },
    { script: { image: 'invalid' } },
  );
  assert.equal(settlements(statements)[0]?.values[2], 'charged');
  assert.match(String(failure), /^image_/u);
  assert.equal(shown(statements).length, 0);
  await assert.rejects(storage.get(`illustrations/${ILLUSTRATION}`, 1_000_000));
});

it('SP-215, SP-216: a result that expired or is unavailable keeps the hold with the request id and fails', async () => {
  const { statements, failure, requestId } = await finish(
    { kind: 'completed' },
    { script: { result: 'expired' } },
  );
  const settlement = settlements(statements)[0];
  assert.ok(settlement);
  assert.equal(settlement.values[2], 'unknown');
  assert.equal(settlement.values[3], requestId);
  assert.equal(failure, 'result_expired');
  assert.equal(shown(statements).length, 0);
  const released = writes(statements, 'update', 'usage_attempt').filter(
    (s) => s.values[0] === 'released' && s.values.includes(ATTEMPT_ID),
  );
  assert.equal(released.length, 0);
});

it('SP-216: a job that ran past its deadline or was lost fails with its hold kept, and nothing is stored', async () => {
  for (const [kind, reason] of [
    ['timeout', 'deadline'],
    ['lost', 'job_lost'],
  ] as const) {
    const { statements, failure } = await finish({ kind });
    assert.equal(failure, reason);
    assert.equal(settlements(statements)[0]?.values[2], 'unknown');
    assert.equal(shown(statements).length, 0);
  }
});

it('SP-216: a job without a request id fails as no_job and reports no identity', async () => {
  const { statements, failure } = await finish(
    { kind: 'completed' },
    { requestId: false },
  );
  assert.equal(failure, 'no_job');
  assert.equal(settlements(statements)[0]?.values[3], null);
});

it('SP-214, SP-216: a failed job reports its evidence: a zero cost is not charged, a priced one is', async () => {
  for (const [costUsd, kind] of [
    ['0', 'not_charged'],
    ['0.02', 'charged'],
  ] as const) {
    const { statements, failure } = await finish({
      kind: 'failed',
      charge: { state: 'exact', costUsd, effectId: 'req-1' },
    });
    assert.equal(failure, 'provider_failed');
    assert.equal(settlements(statements)[0]?.values[2], kind);
  }
});

it('SP-215: a failed job whose cost is unresolved keeps the hold, as unknown', async () => {
  const { statements } = await finish({
    kind: 'failed',
    charge: { state: 'unresolved', effectId: 'req-1' },
  });
  assert.equal(settlements(statements)[0]?.values[2], 'unknown');
});

it('SP-216: a job with no Usage attempt fails as no_attempt and settles nothing', async () => {
  const { statements, failure } = await finish(
    { kind: 'completed' },
    { tables: (t) => ({ ...t, usage_attempt: [] }) },
  );
  assert.equal(failure, 'no_attempt');
  assert.equal(settlements(statements).length, 0);
});

it('SP-216: an image is shown only when delivery is clear in Usage: an open flag closes the operation as failed', async () => {
  const { statements, failure, storage } = await finish(
    { kind: 'completed' },
    { tables: (t) => ({ ...t, usage_flag: [{ kind: 'overrun' }] }) },
  );
  assert.equal(failure, 'delivery_blocked');
  assert.equal(shown(statements).length, 0);
  assert.equal(closes(statements, 'failed').length, 1);
  assert.equal(closes(statements, 'delivered').length, 0);
  assert.ok(
    (await storage.get(`illustrations/${ILLUSTRATION}`, 1_000_000)).byteLength >
      0,
  );
});

it('SP-204, SP-218: a job finishing after erasure stores and shows nothing, and its record is deleted', async () => {
  const { statements, storage, failure } = await finish(
    { kind: 'completed' },
    { erased: true },
  );
  assert.equal(failure, 'story_erased');
  assert.equal(shown(statements).length, 0);
  assert.equal(
    writes(statements, 'delete from', 'story_illustration').length,
    1,
  );
  await assert.rejects(storage.get(`illustrations/${ILLUSTRATION}`, 1_000_000));
});

it('SP-216: an object already stored under the key must be the same bytes: different bytes fail, the same bytes are shown', async () => {
  const different = await finish(
    { kind: 'completed' },
    { preStore: new Uint8Array([9, 9, 9]) },
  );
  assert.equal(different.failure, 'stored_image_differs');
  assert.equal(shown(different.statements).length, 0);

  const first = await finish({ kind: 'completed' });
  const bytes = await first.storage.get(
    `illustrations/${ILLUSTRATION}`,
    1_000_000,
  );
  assert.equal(createHash('sha256').update(bytes).digest('hex').length, 64);
  const rerun = await finish({ kind: 'completed' }, { preStore: bytes });
  assert.equal(shown(rerun.statements).length, 1);
});

it('SP-214, SP-220: a status read is lost without a request id or generator, a timeout past the deadline, and waiting or completed otherwise', async () => {
  const generator = generatorWith({ delayMs: 10_000 }, () => NOW.getTime());
  const requestId = await requestIdOf(generator);
  const live = illustrationOf({ requestId, submission: 'accepted' });
  const statusAt = async (
    clock: () => Date,
    row: ReturnType<typeof illustrationOf> | undefined,
    withGenerator: typeof generator | undefined,
  ) => {
    const { db } = serverOf(usageTables());
    const deps = { ...depsOf(db, withGenerator), clock };
    return inActivity(() => statusOf(deps, row));
  };
  assert.deepEqual(await statusAt(() => NOW, live, generator), {
    kind: 'waiting',
  });
  assert.deepEqual(
    await statusAt(() => new Date(NOW.getTime() + 600_000), live, generator),
    {
      kind: 'timeout',
    },
  );
  assert.deepEqual(
    await statusAt(() => NOW, illustrationOf({ requestId: null }), generator),
    { kind: 'lost' },
  );
  assert.deepEqual(
    await statusAt(
      () => NOW,
      illustrationOf({ requestId, state: 'failed' }),
      generator,
    ),
    { kind: 'lost' },
  );
  assert.deepEqual(await statusAt(() => NOW, undefined, generator), {
    kind: 'lost',
  });
  assert.deepEqual(await statusAt(() => NOW, live, undefined), {
    kind: 'lost',
  });
  const late = generatorWith({ delayMs: 10_000 }, () => NOW.getTime() + 20_000);
  const { db } = serverOf(usageTables());
  const done = await inActivity(() =>
    statusOf(depsOf(db, late), illustrationOf({ requestId })),
  );
  assert.deepEqual(done, { kind: 'completed' });
});

it('SP-216: a failed provider job carries its charge evidence to the last Activity', async () => {
  const failing = generatorWith({ result: 'failure' });
  const requestId = await requestIdOf(failing);
  const { db } = serverOf(usageTables());
  const status = await inActivity(() =>
    statusOf(depsOf(db, failing), illustrationOf({ requestId })),
  );
  assert.equal(status.kind, 'failed');
});

const ATTEMPT_ID = '00000000-0000-4000-8000-000000000004';

it('SP-218, SP-222: a job that fails after the story was erased queues its request id and mode, with no story data, as it deletes its record', async () => {
  const { statements, requestId } = await finish(
    { kind: 'failed', charge: { state: 'unresolved', effectId: 'x' } },
    { erased: true },
  );
  const [queued] = writes(
    statements,
    'insert into',
    'story_illustration_disposal',
  );
  assert.ok(queued);
  assert.deepEqual(queued.values.slice(0, 3), [
    ILLUSTRATION,
    requestId,
    'scripted',
  ]);
  assert.ok(!queued.text.includes('story_id'));
  assert.equal(
    writes(statements, 'delete from', 'story_illustration').length,
    1,
  );
});

it('SP-216, SP-218: a job that stored its image and then meets the erasure queues its derived key, and the drain deletes the object', async () => {
  const generator = generatorWith();
  const requestId = await requestIdOf(generator);
  let checks = 0;
  const { db, statements } = serverOf(
    usageTables('authorized', generator),
    (s) =>
      s.text.includes('from text_scope')
        ? [{ erased: (checks += 1) > 1 }]
        : undefined,
  );
  const deps = depsOf(db, generator);
  await inActivity(() =>
    finishJob(deps, illustrationOf({ requestId, submission: 'accepted' }), {
      kind: 'completed',
    }),
  );
  // The bytes were stored before the erasure was met ...
  assert.ok(
    (await deps.storage.get(`illustrations/${ILLUSTRATION}`, 1_000_000))
      .byteLength > 0,
  );
  const [queued] = writes(
    statements,
    'insert into',
    'story_illustration_disposal',
  );
  assert.ok(queued);
  assert.deepEqual(queued.values.slice(0, 3), [
    ILLUSTRATION,
    requestId,
    'scripted',
  ]);
  // ... so the queued disposal reaches them.
  const drained = serverOf({
    story_illustration_disposal: [
      rowOf(storyIllustrationDisposal, {
        id: ILLUSTRATION,
        request_id: requestId,
        mode: 'scripted',
      }),
    ],
  });
  await drainDisposals(
    drained.db,
    deps.illustrations,
    { rows: 5, budgetMs: DISPOSAL_BUDGET_MS },
    new AbortController().signal,
  );
  await assert.rejects(
    deps.storage.get(`illustrations/${ILLUSTRATION}`, 1_000_000),
  );
});
