// Specification: a job's image is stored once, and a queued disposal is worked until the stored
// image is deleted and the provider confirms (MEX-42, MEX-48, MEX-49).
import assert from 'node:assert/strict';
import { it, onTestFinished, vi } from 'vitest';
import { modelImageJobDisposal } from '../../db/index.js';
import {
  JOB,
  delegatingTo,
  depsOf,
  generatorWith,
  listing,
  requestIdOf,
  rowOf,
  serverOf,
  writes,
  type JobDeps,
} from '../../../test/fixtures/image-job.js';
import { ImageJobRepository } from '../image-job.repository.js';
import { DISPOSAL_BUDGET_MS } from '../image-job-policy.rules.js';
import { StoredImageService } from './stored-image.service.js';

const imagesOf = (deps: JobDeps) =>
  new StoredImageService(
    new ImageJobRepository(deps.db, deps.clock),
    deps.generators,
    deps.storage,
  );

const KEY = `image-jobs/${JOB}`;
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
    await imagesOf(deps).drain(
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

it('MEX-160: a disposal ends when the image is deleted and the provider confirms or has no such job', async () => {
  for (const dispose of ['disposed', 'not_found'] as const) {
    const run = await drain({ dispose });
    assert.deepEqual([removals(run.statements).length, run.gone], [1, true]);
  }
  assert.equal(removals((await drain({ stored: false })).statements).length, 1);
});

it('MEX-160, MEX-177: a job still in progress, an unavailable provider, no generator or a failing store leave the disposal for the next pass, logging fixed text', async () => {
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

it('MEX-159: a pass stops taking disposals once it is aborted or its budget is spent', async () => {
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
  await imagesOf(deps).drain(
    { rows: 5, budgetMs: DISPOSAL_BUDGET_MS },
    new AbortController().signal,
  );
  assert.deepEqual(seen, ['attempt recorded']);
});

it('MEX-161: an entry is removed only while its last attempt is the one the drain recorded', async () => {
  const { statements } = await drain();
  const [removal] = removals(statements);
  assert.match(removal?.text ?? '', /"attempted_at" = \$/u);
  assert.ok(removal?.values.includes(RECORDED));
  assert.ok(removal?.values.includes(JOB));
});

it('MEX-30: a composition without a storage fails at composition', () => {
  const deps = depsOf(serverOf({}).db, generatorWith());
  assert.throws(
    () => Reflect.apply(imagesOf, undefined, [{ ...deps, storage: null }]),
    /no object storage/u,
  );
});

const acquired = {
  kind: 'acquired',
  bytes: new Uint8Array([1, 2, 3]),
  contentType: 'image/png',
  width: 4,
  height: 5,
  sha256: '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81',
} as const;

it('MEX-157, MEX-182: an acquired image is stored once under the job’s key with the caller’s signal, and recorded as it is', async () => {
  const deps = depsOf(serverOf({}).db, generatorWith());
  const put = deps.storage.putIfAbsent.bind(deps.storage);
  const given: unknown[] = [];
  deps.storage.putIfAbsent = (key, bytes, type, abort) => {
    given.push(key, type, abort);
    return put(key, bytes, type, abort);
  };
  const abort = new AbortController().signal;
  const images = imagesOf(deps);
  const record = {
    contentType: 'image/png',
    width: 4,
    height: 5,
    byteSize: 3,
    imageSha256: acquired.sha256,
  };
  const acquire = () => Promise.resolve(acquired);
  assert.deepEqual(await images.store(JOB, acquire, abort), record);
  assert.deepEqual(given, [KEY, 'image/png', abort]);
  // The same bytes are there already.
  assert.deepEqual(await images.store(JOB, acquire, abort), record);
  assert.equal(
    await images.store(
      JOB,
      () =>
        Promise.resolve({
          ...acquired,
          sha256: '0'.repeat(64),
        }),
      abort,
    ),
    'stored_image_differs',
  );
});

it('MEX-155: an image not acquired stores nothing and answers the acquisition’s reason', async () => {
  for (const outcome of [
    { kind: 'invalid', reason: 'type' },
    { kind: 'refused' },
    { kind: 'expired' },
    { kind: 'unavailable', reason: 'transport' },
  ] as const) {
    const { db, statements } = serverOf({});
    const deps = depsOf(db, generatorWith());
    assert.equal(
      await imagesOf(deps).store(
        JOB,
        () => Promise.resolve(outcome),
        new AbortController().signal,
      ),
      `image_${outcome.kind}`,
    );
    await assert.rejects(deps.storage.get(KEY, 10));
    assert.deepEqual(statements, []);
  }
});

it('MEX-160, MEX-177: a provider that throws leaves the disposal, logged by a fixed label only', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const base = generatorWith();
  const { db, statements } = queueOf(await requestIdOf(base));
  const deps = depsOf(
    db,
    delegatingTo(base, {
      dispose: () => Promise.reject(new Error('secret')),
    }),
  );
  await imagesOf(deps).drain(
    { rows: 5, budgetMs: DISPOSAL_BUDGET_MS },
    new AbortController().signal,
  );
  assert.equal(removals(statements).length, 0);
  assert.deepEqual(log.mock.calls, [
    [`image job: disposal ${JOB} is not finished: provider_error`],
  ]);
});

it('MEX-159: a pass takes no further disposal once its budget is spent', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 0 });
  onTestFinished(() => void vi.useRealTimers());
  const base = generatorWith();
  const requestId = await requestIdOf(base);
  for (const [spent, asked] of [
    [29_999, 2],
    [30_000, 1],
  ] as const) {
    const entries = [JOB, JOB].map((id) =>
      rowOf(modelImageJobDisposal, {
        id,
        request_id: requestId,
        route: 'scripted',
        attempted_at: RECORDED,
      }),
    );
    const { db } = serverOf({ model_image_job_disposal: entries.slice(0, 1) }, [
      listing('from "model_image_job_disposal" order by', [5], entries),
    ]);
    let disposals = 0;
    const deps = depsOf(
      db,
      delegatingTo(base, {
        dispose: () => {
          disposals += 1;
          vi.advanceTimersByTime(spent);
          return Promise.resolve({ kind: 'disposed' });
        },
      }),
    );
    await imagesOf(deps).drain(
      { rows: 5, budgetMs: 30_000 },
      new AbortController().signal,
    );
    assert.equal(disposals, asked);
  }
});
