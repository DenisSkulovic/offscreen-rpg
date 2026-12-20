// Specification: a job's time runs from its record, the checks under the story's lock refuse a
// requester who may no longer spend, and an unknown outcome keeps its hold (SP-214, SP-215, SP-220).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  authorizeStep,
  refusalOf,
} from '../../../src/illustrations/authorize.js';
import {
  END,
  SUBMIT,
  holdAndFail,
  pollMsOf,
  unknownOutcome,
  untilOf,
} from '../../../src/illustrations/job.js';
import {
  ILLUSTRATION,
  depsOf,
  generatorWith,
  illustrationOf,
  passageOf,
  serverOf,
  usageTables,
  writes,
} from './illustration-fixtures.js';

it('SP-220: a job runs at most 10 minutes from its record, so a restart never extends it', () => {
  const row = illustrationOf({ createdAt: '2026-06-01T12:00:00.000Z' });
  assert.equal(untilOf(row), Date.parse('2026-06-01T12:10:00.000Z'));
});

it('SP-214: a scripted job is polled every 2 seconds, a live one every 5', () => {
  assert.equal(pollMsOf(generatorWith()), 2_000);
  assert.equal(pollMsOf({ ...generatorWith(), supplier: 'fal' }), 5_000);
  assert.equal(pollMsOf(undefined), 5_000);
});

it('SP-215: an unknown outcome carries the request id only when it is known', () => {
  assert.deepEqual(unknownOutcome(null), { kind: 'unknown' });
  assert.deepEqual(unknownOutcome('req-1'), {
    kind: 'unknown',
    effectId: 'req-1',
  });
});

it('SP-214: the requester, the story and the passage are checked under the lock: each refusal has its own reason', async () => {
  const { tables, extra } = await passageOf('text');
  const refusal = async (
    change: (rows: typeof tables) => typeof tables,
    erased = false,
  ) => {
    const { db } = serverOf(change(tables), (s) =>
      erased && s.text.includes('from text_scope')
        ? [{ erased: true }]
        : extra(s),
    );
    return db.transaction((tx) => refusalOf(tx, illustrationOf()));
  };
  assert.equal(await refusal((t) => t), undefined);
  assert.equal(await refusal((t) => t, true), 'story_erased');
  assert.equal(
    await refusal((t) => ({ ...t, story_member: [] })),
    'not_allowed',
  );
  assert.equal(
    await refusal((t) => ({ ...t, story_passage: [] })),
    'passage_missing',
  );
});

it('SP-214, SP-215: an illustration that is not pending is not authorized, and one past authorization goes straight to its submission', async () => {
  const { db, statements } = serverOf(usageTables());
  const deps = depsOf(db, generatorWith());
  assert.deepEqual(
    await authorizeStep(deps, illustrationOf({ state: 'failed' })),
    END,
  );
  assert.deepEqual(
    await authorizeStep(deps, illustrationOf({ submission: 'accepted' })),
    SUBMIT,
  );
  assert.equal(statements.length, 0);
});

it('SP-215, SP-218: a held job fails keeping its request id, and the record of an erased story is deleted', async () => {
  const { db, statements } = serverOf(usageTables(), (s) =>
    s.text.includes('from text_scope') ? [{ erased: true }] : undefined,
  );
  const next = await holdAndFail(
    depsOf(db, generatorWith()),
    illustrationOf({ submission: 'accepted', requestId: 'req-1' }),
  );
  assert.deepEqual(next, END);
  const settlement = writes(statements, 'insert into', 'usage_settlement')[0];
  assert.deepEqual(
    [settlement?.values[2], settlement?.values[3]],
    ['unknown', 'req-1'],
  );
  const failed = writes(statements, 'update', 'story_illustration')[0];
  assert.deepEqual(
    [failed?.values[0], failed?.values[1], failed?.values[2]],
    ['failed', 'submission_unknown', failed?.values[2]],
  );
  assert.equal(
    writes(statements, 'delete from', 'story_illustration').length,
    1,
  );
  assert.ok(statements.some((s) => s.values.includes(ILLUSTRATION)));
});
