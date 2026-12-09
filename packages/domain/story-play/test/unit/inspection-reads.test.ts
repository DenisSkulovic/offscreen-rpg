import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drizzle } from 'drizzle-orm/pg-proxy';
import type { Db } from '@offscreen/db';
import * as tables from '../../src/db/tables/index.js';
import { AuditUnavailable } from '../../src/inspection/audit.js';
import { inspectionConfigSchema } from '../../src/inspection/config.js';
import { listAttemptEvents } from '../../src/inspection/events.js';
import {
  decodeEventCursor,
  encodeEventCursor,
} from '../../src/inspection/event-cursor.js';
import { readWorkbench } from '../../src/inspection/workbench.js';
import * as schemas from '../../src/schemas/index.js';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const USER = id(1);
const STORY = id(2);
const ATTEMPT = id(3);
const ADMISSION = id(4);
const actor = { userId: USER };
const cfg = inspectionConfigSchema.parse({
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  DEV_INSPECTORS: USER,
});
const NOW = '2026-12-07 10:00:00+00';
const base = { storyId: STORY, requestCorrelation: 'request-1' };

interface Statement {
  readonly sql: string;
  readonly params: unknown[];
}

/** Scripted rows per select, in order; audit inserts are recorded apart. */
function fakeDb(results: unknown[][][], auditDown = false) {
  const queue = [...results];
  const selects: Statement[] = [];
  const audits: unknown[][] = [];
  const tx = drizzle(async (sql, params) => {
    if (sql.startsWith('insert into "story_diagnostic_access"')) {
      if (auditDown) {
        throw new Error('down');
      }
      audits.push(params);
      return { rows: [] };
    }
    selects.push({ sql, params });
    return { rows: queue.shift() ?? [] };
  });
  const db = {
    transaction: (run: (t: unknown) => unknown) => run(tx),
  } as unknown as Db;
  return { db, selects, audits };
}

const member = [['member-1', USER, false, true, true]];
const live = [['development-inspection']];
const authorized = [member, live];

const attemptRow = (over: {
  purpose?: string;
  attempt?: string | null;
  status?: string | null;
  publication?: [string, string | null, number];
}) => {
  const attempt = over.attempt === undefined ? ATTEMPT : over.attempt;
  return [
    ADMISSION,
    over.purpose ?? 'continuation',
    null,
    null,
    attempt,
    attempt && 1,
    attempt && (over.status ?? 'running'),
    attempt && 'started',
    null,
    null,
    ...(over.publication ?? [null, null, null]),
  ];
};
const step = (n: number, reason: string | null = null) => [
  String(n),
  `step-${n}`,
  '1',
  'turn-1',
  null,
  'dispatched',
  reason,
  NOW,
  NOW,
  null,
];
const effect = (n: number) => [
  n,
  `effect-${n}`,
  'read_file',
  '1',
  'ok',
  null,
  NOW,
  NOW,
];

const outcome = (audit: unknown[] | undefined) =>
  ['workbench-manifest', 'attempt-events']
    .flatMap((action) => (audit?.includes(action) ? [action] : []))
    .concat(
      ['ok', 'denied', 'not-found', 'invalid-cursor'].filter((o) =>
        audit?.includes(o),
      ),
    );

test('a foreign story and a foreign attempt give one not-found, each audited', async () => {
  const reads = [
    (db: Db) => readWorkbench(db, cfg, actor, { ...base, attemptId: ATTEMPT }),
    (db: Db) =>
      listAttemptEvents(db, cfg, actor, { ...base, attemptId: ATTEMPT }),
  ];
  for (const [index, read] of reads.entries()) {
    const action = index === 0 ? 'workbench-manifest' : 'attempt-events';
    // No membership, then no designation: nothing of the story is read.
    for (const found of [[[]], [member, []]]) {
      const denied = fakeDb(found);
      assert.deepEqual(await read(denied.db), { kind: 'not-found' });
      assert.equal(denied.selects.length, found.length);
      assert.deepEqual(outcome(denied.audits[0]), [action, 'denied']);
    }
    const missing = fakeDb([...authorized, [], []]);
    assert.deepEqual(await read(missing.db), { kind: 'not-found' });
    assert.deepEqual(outcome(missing.audits[0]), [action, 'not-found']);
    // The attempt lookup is bound to the authorized story.
    assert.ok(missing.selects.at(-1)!.params.includes(STORY));
    assert.ok(
      !missing.selects.some((s) => /story_play_(step|tool_effect)/.test(s.sql)),
    );
  }
});

test('an audit failure discloses nothing; a denial stays not-found', async () => {
  const results = [...authorized, [], [], []];
  await assert.rejects(
    readWorkbench(fakeDb(results, true).db, cfg, actor, base),
    AuditUnavailable,
  );
  assert.deepEqual(
    await readWorkbench(fakeDb([[]], true).db, cfg, actor, base),
    { kind: 'not-found' },
  );
});

test('a manifest names the selected attempt and what is recorded', async () => {
  const run = fakeDb([
    ...authorized,
    [attemptRow({})],
    [['2', '5']],
    [['0', null]],
  ]);
  const result = await readWorkbench(run.db, cfg, actor, base);
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') {
    return;
  }
  const { workbench } = result;
  assert.equal(workbench.phase, 'writing');
  assert.deepEqual(workbench.sections, {
    steps: { state: 'available', count: 2 },
    effects: { state: 'unavailable', coverage: 'not recorded' },
  });
  assert.deepEqual(decodeEventCursor(STORY, ATTEMPT, workbench.cursor!), {
    step: 5,
    effect: 0,
  });
  assert.equal(run.audits.length, 1);
  assert.deepEqual(outcome(run.audits[0]), ['workbench-manifest', 'ok']);
});

test('an authored publication has no trace and counts nothing', async () => {
  const row = attemptRow({
    purpose: 'prepared-opening',
    attempt: null,
    publication: [id(7), null, 1],
  });
  const run = fakeDb([...authorized, [row]]);
  const result = await readWorkbench(run.db, cfg, actor, base);
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') {
    return;
  }
  const na = { state: 'unavailable', coverage: 'not applicable' };
  assert.deepEqual(result.workbench.sections, { steps: na, effects: na });
  assert.equal(result.workbench.cursor, null);
  assert.equal(result.workbench.selected?.publicationSequence, 1);
  assert.equal(run.selects.length, 3);
});

test('a retried admission gives its publication to the publishing attempt only', async () => {
  const failed = attemptRow({
    status: 'failed_known',
    publication: [id(7), id(8), 2],
  });
  const run = fakeDb([...authorized, [failed], [['0', null]], [['0', null]]]);
  const result = await readWorkbench(run.db, cfg, actor, base);
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') {
    return;
  }
  assert.equal(result.workbench.phase, 'failed');
  assert.equal(result.workbench.selected?.publicationSequence, null);
});

const events = (db: Db, after?: string) =>
  listAttemptEvents(db, cfg, actor, { ...base, attemptId: ATTEMPT, after });
const owned = [[ATTEMPT]];
const range = <T>(n: number, row: (i: number) => T) =>
  Array.from({ length: n }, (_, i) => row(i + 1));

test('events page by each ordinal, at most 100 rows, with one audit row', async () => {
  const run = fakeDb([
    ...authorized,
    owned,
    range(60, (i) => step(i)),
    range(41, effect),
  ]);
  const page = await events(run.db);
  assert.equal(page.kind, 'ok');
  if (page.kind !== 'ok') {
    return;
  }
  assert.equal(page.steps.length, 60);
  assert.equal(page.effects.length, 40);
  assert.equal(page.more, true);
  assert.deepEqual(decodeEventCursor(STORY, ATTEMPT, page.cursor), {
    step: 60,
    effect: 40,
  });
  assert.equal(run.audits.length, 1);
  assert.deepEqual(outcome(run.audits[0]), ['attempt-events', 'ok']);
  // No body, digest or served observation is selected.
  for (const { sql } of run.selects) {
    assert.doesNotMatch(sql, /digest|served_observations|manifest|content/);
  }

  const next = fakeDb([...authorized, owned, [], []]);
  const rest = await events(next.db, page.cursor);
  assert.ok(next.selects[3]!.params.map(String).includes('60'));
  assert.ok(next.selects[4]!.params.includes(40));
  assert.equal(rest.kind === 'ok' && rest.cursor, page.cursor);
  assert.equal(rest.kind === 'ok' && rest.more, false);
});

test('events stop at the byte bound and still progress past one large row', async () => {
  const big = 'r'.repeat(100 * 1024);
  const run = fakeDb([
    ...authorized,
    owned,
    range(3, (i) => step(i, big)),
    [effect(1)],
  ]);
  const page = await events(run.db);
  assert.equal(page.kind, 'ok');
  if (page.kind !== 'ok') {
    return;
  }
  assert.deepEqual([page.steps.length, page.effects.length], [2, 0]);
  assert.equal(page.more, true);

  const huge = fakeDb([
    ...authorized,
    owned,
    [step(1, 'r'.repeat(300 * 1024))],
    [],
  ]);
  const one = await events(huge.db);
  assert.equal(one.kind === 'ok' && one.steps.length, 1);
});

test('a cursor is bound to its story and attempt', async () => {
  const at = { step: 1, effect: 1 };
  for (const cursor of [
    'junk',
    encodeEventCursor(id(9), ATTEMPT, at),
    encodeEventCursor(STORY, id(9), at),
  ]) {
    const run = fakeDb([...authorized, owned]);
    assert.deepEqual(await events(run.db, cursor), { kind: 'invalid-cursor' });
    assert.equal(run.selects.length, 3);
    assert.deepEqual(outcome(run.audits[0]), [
      'attempt-events',
      'invalid-cursor',
    ]);
  }
});

test('the DTO value lists equal the table lists', () => {
  const pairs = [
    [schemas.inspectionPurposeSchema, tables.ADMISSION_PURPOSES],
    [schemas.inspectionAttemptStatusSchema, tables.ATTEMPT_STATUSES],
    [schemas.inspectionStepStatusSchema, tables.STEP_STATUSES],
    [schemas.inspectionEffectStatusSchema, tables.TOOL_EFFECT_STATUSES],
  ] as const;
  for (const [schema, values] of pairs) {
    assert.deepEqual(schema.options, [...values]);
  }
});
