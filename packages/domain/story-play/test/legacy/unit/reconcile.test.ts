import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ScheduleAlreadyRunning,
  WorkflowExecutionAlreadyStartedError,
} from '@temporalio/client';
import { WorkflowNotFoundError } from '@temporalio/common';
import type { ScheduleUpdateOptions } from '@temporalio/client';
import type { Duration } from '@temporalio/common';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { Db } from '@offscreen/db';
import {
  startAdmitted,
  startAttempt,
} from '../../../src/legacy/execution/start.js';
import type { TemporalClient } from '../../../src/legacy/execution/start.js';
import type { closeUnboundAttempt } from '../../../src/legacy/writing/attempts/close.js';
import {
  advanceErasure,
  deleteStoryExecutions,
} from '../../../src/legacy/execution/recovery/erasure.js';
import {
  dueOpeningsQuery,
  erasurePendingQuery,
  heldAttemptsQuery,
  pendingStartsQuery,
  unclosedAttemptsQuery,
} from '../../../src/legacy/execution/recovery/queries.js';
import { reconcile } from '../../../src/legacy/execution/recovery/reconcile.js';
import { headRow } from '../../fixtures/rows.js';
import { scriptedWorld } from '../../fixtures/scripted-world.js';
import {
  ensureReconcileSchedule,
  isCurrentSchedule,
  type ScheduleClient,
  type ScheduleSnapshot,
} from '../../../src/legacy/execution/recovery/schedule.js';

type Rows = Record<string, unknown>[];

const text = (query: SQL) => new PgDialect().sqlToQuery(query).sql;

function fakeDb(answer: (sql: string) => Rows = () => []) {
  const world = scriptedWorld({ answer: (statement) => answer(statement) });
  const written = () => world.statements.filter((s) => /^\s*update/.test(s));
  return {
    db: world.db,
    get statements() {
      return world.statements;
    },
    written,
  };
}

interface Execution {
  readonly type?: string;
  readonly status: string;
}

function fakeClient(
  executions: Record<string, Execution> = {},
  failures: { start?: Error; delete?: Error } = {},
) {
  const starts: {
    type: string;
    options: Parameters<TemporalClient['workflow']['start']>[1];
  }[] = [];
  const cancelled: string[] = [];
  const deleted: unknown[] = [];
  const client: TemporalClient = {
    options: { namespace: 'ns' },
    withDeadline: <T>(_: number, run: () => Promise<T>) => run(),
    workflow: {
      start: (type, options) => {
        starts.push({ type, options });
        if (failures.start) {
          throw failures.start;
        }
        if (executions[options.workflowId]) {
          throw new WorkflowExecutionAlreadyStartedError('started', 'w', type);
        }
        return Promise.resolve();
      },
      getHandle: (workflowId) => ({
        describe: () => {
          const found = executions[workflowId];
          if (!found) {
            throw new WorkflowNotFoundError('absent', workflowId, undefined);
          }
          return Promise.resolve({
            type: found.type ?? 'attemptWorkflow',
            workflowId,
            status: { name: found.status },
          });
        },
        cancel: () => {
          cancelled.push(workflowId);
          return Promise.resolve();
        },
      }),
    },
    workflowService: {
      deleteWorkflowExecution: (request) => {
        if (failures.delete) {
          throw failures.delete;
        }
        deleted.push(request);
        return Promise.resolve();
      },
    },
  };
  return { client, starts, cancelled, deleted };
}

const ID = '00000000-0000-4000-8000-00000000000a';
const WORKFLOW = `story-play-attempt-${ID}`;
const pending = (s: string): Rows =>
  s.includes("start_state = 'pending'") ? [{ '?column?': 1 }] : [];

const startDeps = (
  db: Db,
  client: TemporalClient,
  logged: unknown[] = [],
): Parameters<typeof startAdmitted>[1] => ({
  db,
  client,
  taskQueue: 'queue',
  log: (_, error) => logged.push(error),
});

test('a pending attempt starts once with the attempt identity', async () => {
  const { client, starts } = fakeClient();
  const outcome = await startAttempt(startDeps(fakeDb(pending).db, client), ID);
  assert.equal(outcome, 'started');
  assert.deepEqual(starts, [
    {
      type: 'attemptWorkflow',
      options: {
        workflowId: WORKFLOW,
        taskQueue: 'queue',
        args: [{ attemptId: ID }],
        workflowRunTimeout: '24 hours',
        workflowIdReusePolicy: 'REJECT_DUPLICATE',
      },
    },
  ]);
});

test('an attempt that is not pending is never started again', async () => {
  const { client, starts } = fakeClient();
  const outcome = await startAttempt(startDeps(fakeDb().db, client), ID);
  assert.equal(outcome, 'not_pending');
  assert.equal(starts.length, 0);
});

test('already started is success only for the same workflow type', async () => {
  const same = fakeClient({ [WORKFLOW]: { status: 'RUNNING' } });
  assert.equal(
    await startAttempt(startDeps(fakeDb(pending).db, same.client), ID),
    'already_started',
  );
  const other = fakeClient({
    [WORKFLOW]: { status: 'RUNNING', type: 'otherWorkflow' },
  });
  await assert.rejects(
    startAttempt(startDeps(fakeDb(pending).db, other.client), ID),
    WorkflowExecutionAlreadyStartedError,
  );
});

test('startAdmitted starts admitted and replayed receipts and nothing else', async () => {
  const command = {
    storyId: 's',
    admissionId: 'm',
    attemptId: ID,
  } as const;
  for (const status of ['admitted', 'replayed'] as const) {
    const { client, starts } = fakeClient();
    await startAdmitted(
      { status, ...command },
      startDeps(fakeDb(pending).db, client),
    );
    assert.equal(starts.length, 1, status);
  }
  const { client, starts } = fakeClient();
  const db = fakeDb(pending);
  await startAdmitted(
    { status: 'refused', code: 'not_available' },
    startDeps(db.db, client),
  );
  await startAdmitted(
    { status: 'admitted', ...command, attemptId: null },
    startDeps(db.db, client),
  );
  assert.equal(starts.length, 0);
  assert.equal(db.statements.length, 0);
});

test('startAdmitted swallows and logs a start failure', async () => {
  const failure = new Error('temporal is down');
  const { client } = fakeClient({}, { start: failure });
  const logged: unknown[] = [];
  await startAdmitted(
    { status: 'admitted', storyId: 's', admissionId: 'm', attemptId: ID },
    startDeps(fakeDb(pending).db, client, logged),
  );
  assert.deepEqual(logged, [failure]);
});

test('batch selections are bounded and filtered', () => {
  const starts = text(pendingStartsQuery());
  assert.match(starts, /status = 'running' and start_state = 'pending'/);
  assert.match(starts, /usage_operation_id is not null/);
  assert.match(starts, /interval '30 seconds'/);
  const openings = text(dueOpeningsQuery());
  assert.match(openings, /opening_policy = 'continue'/);
  assert.match(openings, /opening_block is null/);
  assert.match(openings, /not exists/);
  assert.match(text(heldAttemptsQuery()), /a\.status = 'held'/);
  for (const query of [
    pendingStartsQuery,
    dueOpeningsQuery,
    heldAttemptsQuery,
    erasurePendingQuery,
    unclosedAttemptsQuery,
  ]) {
    assert.deepEqual(new PgDialect().sqlToQuery(query()).params, [50]);
  }
});

const marked = (status: string, unbound = false) => ({
  id: ID,
  status,
  unbound,
  marked: 't',
});

test('erasure cancels a running attempt and keeps the marker', async () => {
  const { client, cancelled, deleted } = fakeClient({
    [WORKFLOW]: { status: 'RUNNING' },
  });
  const { db, written } = fakeDb();
  assert.equal(
    await advanceErasure(client, db, marked('running')),
    'cancel_requested',
  );
  assert.deepEqual(cancelled, [WORKFLOW]);
  assert.equal(deleted.length, 0);
  assert.equal(written().length, 0);
});

test('erasure leaves an open sealed or held execution to finish', async () => {
  for (const status of ['sealed', 'held']) {
    const { client, cancelled, deleted } = fakeClient({
      [WORKFLOW]: { status: 'RUNNING' },
    });
    const { db, written } = fakeDb();
    assert.equal(
      await advanceErasure(client, db, marked(status)),
      'waiting',
      status,
    );
    assert.equal(cancelled.length + deleted.length + written().length, 0);
  }
});

test('erasure never clears the marker of a running attempt', async () => {
  const closes: unknown[] = [];
  const advance = async (
    executions: Record<string, Execution>,
    unbound: boolean,
    result: Awaited<ReturnType<typeof closeUnboundAttempt>> = {
      status: 'committed',
      value: { kind: 'failed_known', failureCode: 'content-erased' },
    },
  ) => {
    const { client, cancelled, deleted } = fakeClient(executions);
    const { db, written } = fakeDb();
    const step = await advanceErasure(client, db, marked('running', unbound), {
      closeUnboundAttempt: (_, input) => {
        closes.push(input);
        return Promise.resolve(result);
      },
    });
    assert.equal(cancelled.length + deleted.length + written().length, 0);
    return step;
  };
  const closed = { [WORKFLOW]: { status: 'COMPLETED' as const } };
  // A bound attempt is the ended-Run class's to close; a missing one is still started.
  assert.equal(await advance(closed, false), 'waiting');
  assert.equal(await advance({}, false), 'waiting');
  assert.equal(await advance({}, true), 'waiting');
  assert.equal(closes.length, 0);
  assert.equal(await advance(closed, true), 'attempt_closed');
  assert.deepEqual(closes, [
    { attemptId: ID, outcome: { failureCode: 'content-erased' } },
  ]);
  const unsettled: Awaited<ReturnType<typeof closeUnboundAttempt>>[] = [
    { status: 'commitUnknown' },
    { status: 'committed', value: { kind: 'close_refused', reason: 'r' } },
  ];
  for (const result of unsettled) {
    assert.equal(await advance(closed, true, result), 'waiting');
  }
});

test('erasure deletes a closed execution, then clears that marker', async () => {
  for (const status of ['published', 'held']) {
    const { client, deleted } = fakeClient({
      [WORKFLOW]: { status: 'COMPLETED' },
    });
    const { db, written } = fakeDb();
    assert.equal(
      await advanceErasure(client, db, marked(status)),
      'deleted',
      status,
    );
    assert.deepEqual(deleted, [
      { namespace: 'ns', workflowExecution: { workflowId: WORKFLOW } },
    ]);
    assert.match(
      headRow(written(), 'expected erasure update'),
      /erasure_pending_at = \$2::timestamptz/,
    );
    assert.match(
      headRow(written(), 'expected erasure update'),
      /status <> 'running'/,
    );
  }
});

test('erasure treats a missing execution as done and keeps the marker on failure', async () => {
  const gone = Object.assign(new Error('gone'), {
    code: 5,
    details: '',
    metadata: {},
  });
  // Absent when asked, and gone between the question and the delete.
  for (const client of [
    fakeClient().client,
    fakeClient({ [WORKFLOW]: { status: 'COMPLETED' } }, { delete: gone })
      .client,
  ]) {
    const absent = fakeDb();
    assert.equal(
      await advanceErasure(client, absent.db, marked('held')),
      'deleted',
    );
    assert.equal(absent.written().length, 1);
  }

  const failed = fakeDb((s) => {
    if (s.includes('::text as marked')) {
      return [marked('held')];
    }
    return s.includes('for no key update of a') ? [{ id: ID }] : [];
  });
  const result = await deleteStoryExecutions(
    fakeClient(
      { [WORKFLOW]: { status: 'COMPLETED' } },
      { delete: new Error('unavailable') },
    ).client,
    failed.db,
    's',
  );
  assert.deepEqual(result, { deleted: 0, pending: 1 });
  // The marking only, under the exclusive scope lock and ordered row locks.
  assert.equal(failed.written().length, 1);
  assert.match(
    headRow(failed.statements, 'scope lock'),
    /pg_advisory_xact_lock\(/,
  );
  assert.match(
    headRow(failed.statements.slice(1), 'row lock'),
    /order by a\.id for no key update of a/,
  );
});

test('a pass ends a marked unbound attempt whose Workflow is over', async () => {
  const { db, written } = fakeDb((s) =>
    s.includes('::text as marked')
      ? [{ ...marked('running', true), story_id: 's' }]
      : [],
  );
  const hinted: string[] = [];
  const report = await reconcile({
    ...startDeps(
      db,
      fakeClient({ [WORKFLOW]: { status: 'COMPLETED' } }).client,
    ),
    authority: {},
    hints: { storyChanged: (storyId) => void hinted.push(storyId) },
    closeUnboundAttempt: () =>
      Promise.resolve({
        status: 'committed',
        value: { kind: 'failed_known', failureCode: 'content-erased' },
      }),
  });
  assert.deepEqual(
    [report.attemptsClosed, report.executionsDeleted, report.failed],
    [1, 0, 0],
  );
  assert.deepEqual(hinted, ['s']);
  assert.equal(written().length, 0);
});

test('a pass starts, admits, resolves and deletes, and one failure stops nothing', async () => {
  const openedAdmissionId = '00000000-0000-4000-8000-00000000000b';
  const { db } = fakeDb((s) => {
    if (s.includes("a.status in ('running', 'sealed')")) {
      return [];
    }
    if (s.includes("interval '30 seconds'")) {
      return [{ id: ID }];
    }
    if (s.includes('story_publication')) {
      return [{ id: 'init' }];
    }
    if (s.includes("a.status = 'held'")) {
      return [
        { id: 'broken', executor_ref: 'run', story_id: 's' },
        { id: 'cleared', executor_ref: 'run', story_id: 's' },
      ];
    }
    if (s.includes('::text as marked')) {
      return [{ ...marked('published'), story_id: 's' }];
    }
    return pending(s);
  });
  const { client, starts } = fakeClient();
  const hinted: string[] = [];
  const closes: unknown[] = [];
  const report = await reconcile({
    ...startDeps(db, client),
    authority: {},
    hints: { storyChanged: (storyId) => void hinted.push(storyId) },
    admitOpening: () =>
      Promise.resolve({
        status: 'admitted',
        storyId: 'opened',
        admissionId: 'm',
        attemptId: openedAdmissionId,
      }),
    closeAttempt: (_, input) => {
      closes.push(input);
      if (input.attemptId === 'broken') {
        throw new Error('broken row');
      }
      return Promise.resolve({
        status: 'committed',
        value: { kind: 'failed_known', failureCode: 'held_resolved' },
      });
    },
  });
  assert.deepEqual(report, {
    started: 2,
    openingsAdmitted: 1,
    holdsResolved: 1,
    attemptsClosed: 0,
    sealsPublished: 0,
    executionsDeleted: 1,
    failed: 1,
  });
  assert.deepEqual(
    starts.map(({ options }) => options.workflowId),
    [WORKFLOW, `story-play-attempt-${openedAdmissionId}`],
  );
  assert.deepEqual(hinted, ['opened', 's']);
  assert.equal(closes.length, 2);
});

test('only an ended Run is closed out; a seal is published unless blocked', async () => {
  const ref = JSON.stringify(['ns', WORKFLOW, 'run-1']);
  const pass = async (
    executions: Record<string, Execution>,
    options: { expired?: boolean; executorRef?: string; blocked?: true } = {},
  ) => {
    const { db } = fakeDb((s) =>
      s.includes("a.status in ('running', 'sealed')")
        ? [
            {
              id: ID,
              executor_ref: options.executorRef ?? ref,
              story_id: 's',
              expired: options.expired ?? false,
            },
          ]
        : [],
    );
    const calls: string[] = [];
    const report = await reconcile({
      ...startDeps(db, fakeClient(executions).client),
      authority: {},
      closeAttempt: () => {
        calls.push('close');
        return Promise.resolve({
          status: 'committed',
          value: { kind: 'sealed' },
        });
      },
      publishAttempt: () => {
        calls.push('publish');
        return Promise.resolve(
          options.blocked
            ? { kind: 'blocked', reasons: [] }
            : {
                kind: 'published',
                publicationId: 'p',
                sequence: 1,
                replayed: false,
              },
        );
      },
    });
    return [calls.join(), report.sealsPublished, report.failed];
  };
  const run = (status: string) => ({ [WORKFLOW]: { status } });
  for (const status of ['RUNNING', 'UNKNOWN', 'UNSPECIFIED', 'PAUSED']) {
    assert.deepEqual(await pass(run(status)), ['', 0, 0], status);
  }
  for (const status of ['COMPLETED', 'FAILED', 'TERMINATED', 'TIMED_OUT']) {
    assert.deepEqual(await pass(run(status)), ['close,publish', 1, 0], status);
  }
  assert.deepEqual(await pass({}), ['', 0, 0]);
  const unreachable = new Proxy(
    {},
    {
      get: () => {
        throw new Error('unavailable');
      },
    },
  );
  assert.deepEqual(await pass(unreachable, { expired: true }), ['', 0, 1]);
  assert.deepEqual(await pass({}, { expired: true }), ['close,publish', 1, 0]);
  const foreign = JSON.stringify(['other', WORKFLOW, 'run-1']);
  assert.deepEqual(await pass({}, { executorRef: foreign, expired: true }), [
    '',
    0,
    1,
  ]);
  assert.deepEqual(await pass(run('FAILED'), { blocked: true }), [
    'close,publish',
    0,
    0,
  ]);
});

const described = (
  every: number,
  overlap: string,
  taskQueue = 'queue',
  timeout: { workflowRunTimeout?: Duration } = { workflowRunTimeout: 600_000 },
): ScheduleSnapshot => ({
  spec: { intervals: [{ every, offset: 0 }], calendars: [] },
  action: { workflowType: 'reconcileWorkflow', taskQueue, ...timeout },
  policies: { overlap },
  state: { paused: false },
});

test('the schedule comparison is exact on spec, action and overlap', () => {
  assert.ok(isCurrentSchedule(described(60_000, 'SKIP'), 'queue'));
  assert.ok(!isCurrentSchedule(described(30_000, 'SKIP'), 'queue'));
  assert.ok(!isCurrentSchedule(described(60_000, 'ALLOW_ALL'), 'queue'));
  assert.ok(!isCurrentSchedule(described(60_000, 'SKIP', 'old'), 'queue'));
});

test('a pass that does not finish within its 10-minute run timeout ends, so the next pass can start', async () => {
  // A schedule from before the run timeout, or with another, is brought up to date.
  assert.ok(
    !isCurrentSchedule(described(60_000, 'SKIP', 'queue', {}), 'queue'),
  );
  assert.ok(
    !isCurrentSchedule(
      described(60_000, 'SKIP', 'queue', { workflowRunTimeout: 3_600_000 }),
      'queue',
    ),
  );
  let created: { action?: { workflowRunTimeout?: unknown } } | undefined;
  const client: ScheduleClient = {
    schedule: {
      create: (options) => {
        created = options;
        return Promise.resolve();
      },
      getHandle: () => {
        throw new Error('the schedule was created');
      },
    },
  };
  assert.equal(await ensureReconcileSchedule(client, 'queue'), 'created');
  assert.equal(created?.action?.workflowRunTimeout, 600_000);
});

test('ensureReconcileSchedule creates, keeps or updates', async () => {
  const run = async (existing?: ReturnType<typeof described>) => {
    const updates: ScheduleUpdateOptions[] = [];
    const client: ScheduleClient = {
      schedule: {
        create: () => {
          if (existing) {
            throw new ScheduleAlreadyRunning('exists', 'id');
          }
          return Promise.resolve();
        },
        getHandle: () => ({
          describe: () => {
            if (!existing) {
              throw new Error('no schedule');
            }
            return Promise.resolve(existing);
          },
          update: (change) => {
            if (!existing) {
              throw new Error('no schedule');
            }
            updates.push(change({ ...existing, state: { paused: true } }));
            return Promise.resolve();
          },
        }),
      },
    };
    return {
      outcome: await ensureReconcileSchedule(client, 'queue'),
      updates,
    };
  };
  assert.equal((await run()).outcome, 'created');
  assert.equal((await run(described(60_000, 'SKIP'))).outcome, 'unchanged');
  const changed = await run(described(30_000, 'SKIP'));
  assert.equal(changed.outcome, 'updated');
  const scheduleUpdate = headRow(changed.updates, 'expected schedule update');
  assert.deepEqual(scheduleUpdate.spec, { intervals: [{ every: 60_000 }] });
  assert.deepEqual(scheduleUpdate.state, { paused: true });
});
