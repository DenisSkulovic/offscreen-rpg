// Specification: a disposal holds no subject and is worked until the stored image is deleted and
// the provider confirms (MEX-47 to MEX-49).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { modelImageJob, modelImageJobDisposal } from '../../src/db/tables.js';
import {
  disposeImageJobs,
  drainImageDisposals,
} from '../../src/image-job/disposal.js';
import { DISPOSAL_BUDGET_MS } from '../../src/image-job/policy.js';
import {
  JOB,
  depsOf,
  generatorWith,
  listing,
  requestIdOf,
  rowOf,
  serverOf,
  writes,
} from './image-job-fixtures.js';

const KEY = `image-jobs/${JOB}`;
const OTHER = '00000000-0000-4000-8000-000000000009';
const RECORDED = '2026-06-01T12:00:00.000Z';

/** One queued entry whose last attempt was at RECORDED: the read of up to five finds it. */
function queueOf(requestId: string) {
  const entry = rowOf(modelImageJobDisposal, {
    id: JOB,
    request_id: requestId,
    route: 'scripted',
    attempted_at: RECORDED,
  });
  return serverOf({ model_image_job_disposal: [entry] }, [
    listing('from "model_image_job_disposal" order by', [5], [entry]),
  ]);
}

/** A disposal queue holding one disposal, drained against a generator answering as scripted. */
async function drain(
  options: {
    dispose?: 'disposed' | 'not_found' | 'not_finished' | 'unavailable';
    stored?: boolean;
    storageFails?: boolean;
    noGenerator?: boolean;
    budgetMs?: number;
    signal?: AbortSignal;
  } = {},
) {
  const generator = generatorWith({ dispose: options.dispose ?? 'disposed' });
  const requestId = await requestIdOf(generator);
  const { db, statements } = queueOf(requestId);
  const deps = depsOf(db, options.noGenerator ? undefined : generator);
  if (options.stored !== false) {
    await deps.storage.putIfAbsent(KEY, new Uint8Array([1]), 'image/png');
  }
  if (options.storageFails) {
    deps.storage.delete = () => Promise.reject(new Error('down'));
  }
  const log = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => void logged.push(args);
  try {
    await drainImageDisposals(
      db,
      deps,
      { rows: 5, budgetMs: options.budgetMs ?? DISPOSAL_BUDGET_MS },
      options.signal ?? new AbortController().signal,
    );
  } finally {
    console.error = log;
  }
  const gone = await deps.storage.get(KEY, 10).then(
    () => false,
    () => true,
  );
  return { statements, gone, logged };
}

const removals = (statements: Parameters<typeof writes>[0]) =>
  writes(statements, 'delete from', 'model_image_job_disposal');

it('MEX-48: a disposal ends when the image is deleted and the provider confirms or has no such job', async () => {
  for (const dispose of ['disposed', 'not_found'] as const) {
    const run = await drain({ dispose });
    assert.deepEqual([removals(run.statements).length, run.gone], [1, true]);
  }
  assert.equal(removals((await drain({ stored: false })).statements).length, 1);
});

it('MEX-48: a job still in progress, an unavailable provider, no generator or a failing store leave the disposal for the next pass, logging fixed text', async () => {
  for (const [options, expected] of [
    [{ dispose: 'not_finished' as const }, 'not_finished'],
    [{ dispose: 'unavailable' as const }, 'unavailable'],
    [{ noGenerator: true }, 'no_generator'],
    [{ storageFails: true }, 'storage_unavailable'],
  ] as const) {
    const run = await drain(options);
    assert.equal(removals(run.statements).length, 0);
    assert.deepEqual(run.logged, [
      [`image job: disposal ${JOB} is not finished: ${expected}`],
    ]);
  }
  assert.equal((await drain({ dispose: 'not_finished' })).gone, true);
});

it('MEX-48: a pass stops taking disposals once it is aborted or its budget is spent', async () => {
  for (const options of [{ signal: AbortSignal.abort() }, { budgetMs: 0 }]) {
    const { statements } = await drain(options);
    assert.equal(removals(statements).length, 0);
    assert.equal(
      writes(statements, 'update', 'model_image_job_disposal').length,
      0,
    );
  }
});

it('MEX-48: a pass reads the oldest first by last attempt (else queueing) then id, and records each attempt before it starts', async () => {
  const generator = generatorWith();
  const { db, statements } = queueOf(await requestIdOf(generator));
  const deps = depsOf(db, generator);
  const seen: string[] = [];
  const deleteObject = deps.storage.delete.bind(deps.storage);
  deps.storage.delete = (key, signal) => {
    seen.push(
      writes(statements, 'update', 'model_image_job_disposal').length > 0
        ? 'attempt recorded'
        : 'attempt not recorded',
    );
    return deleteObject(key, signal);
  };
  await drainImageDisposals(
    db,
    deps,
    { rows: 5, budgetMs: DISPOSAL_BUDGET_MS },
    new AbortController().signal,
  );
  assert.deepEqual(seen, ['attempt recorded']);
  const select = statements.find((s) => s.text.startsWith('select'));
  assert.match(
    select?.text ?? '',
    /order by coalesce\("model_image_job_disposal"\."attempted_at", "model_image_job_disposal"\."created_at"\) asc, "model_image_job_disposal"\."id" asc/u,
  );
  assert.equal(select?.values.at(-1), 5);
});

it('MEX-49: an entry is removed only while its last attempt is the one the drain recorded', async () => {
  const { statements } = await drain();
  const [removal] = removals(statements);
  assert.match(removal?.text ?? '', /"attempted_at" = \$/u);
  assert.ok(removal?.values.includes(RECORDED));
  assert.ok(removal?.values.includes(JOB));
});

it('MEX-47: a queued disposal holds the job id, the request id and the route, and nothing of the subject', async () => {
  const { db, statements } = serverOf({}, [
    listing(
      'from "model_image_job"',
      [OTHER],
      [
        rowOf(modelImageJob, {
          id: OTHER,
          request_id: 'req-1',
          route: 'scripted',
        }),
      ],
    ),
  ]);
  await db.transaction((tx) => disposeImageJobs(tx, [OTHER]));
  const [insert] = writes(
    statements,
    'insert into',
    'model_image_job_disposal',
  );
  assert.ok(insert);
  assert.deepEqual(insert.values.slice(0, 3), [OTHER, 'req-1', 'scripted']);
  assert.ok(!insert.text.includes('subject'));
  assert.ok(!insert.text.includes('object_key'));
  assert.ok(insert.text.includes('on conflict ("id") do update'));
});

it('MEX-47: no job to dispose of asks nothing of the database', async () => {
  const { db, statements } = serverOf({});
  await db.transaction((tx) => disposeImageJobs(tx, []));
  assert.equal(
    writes(statements, 'insert into', 'model_image_job_disposal').length,
    0,
  );
});
