// Specification: an erased illustration's stored image and provider job are queued without any
// story data and deleted by the recovery pass until both are gone (SP-218, SP-222); a job
// unfinished at its deadline is asked to stop (SP-220).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { storyIllustrationDisposal } from '../../../src/db/tables/illustrations.js';
import {
  drainDisposals,
  queueDisposal,
} from '../../../src/illustrations/disposal.js';
import { DISPOSAL_BUDGET_MS } from '../../../src/illustrations/policy.js';
import { cancelJob } from '../../../src/illustrations/finish.js';
import {
  ILLUSTRATION,
  depsOf,
  generatorWith,
  illustrationOf,
  inActivity,
  requestIdOf,
  rowOf,
  serverOf,
  usageTables,
  writes,
} from './illustration-fixtures.js';

const KEY = `illustrations/${ILLUSTRATION}`;
const OTHER = '00000000-0000-4000-8000-000000000009';

/** A disposal queue holding one disposal, drained against a generator answering as scripted. */
async function drain(
  options: {
    dispose?: 'disposed' | 'not_found' | 'not_finished' | 'unavailable';
    requestId?: string | null;
    stored?: boolean;
    storageFails?: boolean;
    noGenerator?: boolean;
  } = {},
) {
  const generator = generatorWith({ dispose: options.dispose ?? 'disposed' });
  const requestId =
    options.requestId === undefined
      ? await requestIdOf(generator)
      : options.requestId;
  const { db, statements } = serverOf({
    story_illustration_disposal: [
      rowOf(storyIllustrationDisposal, {
        id: ILLUSTRATION,
        request_id: requestId,
        mode: 'scripted',
      }),
    ],
  });
  const deps = depsOf(db, options.noGenerator ? undefined : generator);
  if (options.stored !== false) {
    await deps.storage.putIfAbsent(KEY, new Uint8Array([1]), 'image/png');
  }
  if (options.storageFails) {
    deps.illustrations.storage.delete = () => Promise.reject(new Error('down'));
  }
  const log = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => void logged.push(args);
  try {
    await drainDisposals(
      db,
      deps.illustrations,
      { rows: 10, budgetMs: DISPOSAL_BUDGET_MS },
      new AbortController().signal,
    );
  } finally {
    console.error = log;
  }
  const gone = await deps.storage.get(KEY, 10).then(
    () => false,
    () => true,
  );
  return {
    removed: writes(statements, 'delete from', 'story_illustration_disposal')
      .length,
    gone,
    logged,
  };
}

it('SP-218: a disposal ends when the image is deleted and the provider confirms or has no such job', async () => {
  for (const dispose of ['disposed', 'not_found'] as const) {
    const run = await drain({ dispose });
    assert.deepEqual([run.removed, run.gone], [1, true]);
  }
  const absent = await drain({ stored: false });
  assert.equal(absent.removed, 1);
});

it('SP-218: a job still in progress, an unavailable provider, no generator or a failing store leave the disposal for the next pass, logging fixed text', async () => {
  for (const [options, expected] of [
    [{ dispose: 'not_finished' as const }, 'not_finished'],
    [{ dispose: 'unavailable' as const }, 'unavailable'],
    [{ noGenerator: true }, 'no_generator'],
    [{ storageFails: true }, 'storage_unavailable'],
  ] as const) {
    const run = await drain(options);
    assert.equal(run.removed, 0);
    assert.deepEqual(run.logged, [
      [
        `story play: illustration disposal ${ILLUSTRATION} is not finished: ${expected}`,
      ],
    ]);
  }
  // The image is deleted even when the provider is not yet done; the next pass repeats both safely.
  assert.equal((await drain({ dispose: 'not_finished' })).gone, true);
});

it('SP-218: a pass stops taking disposals once it is aborted', async () => {
  const generator = generatorWith();
  const { db, statements } = serverOf({
    story_illustration_disposal: [
      rowOf(storyIllustrationDisposal, {
        id: ILLUSTRATION,
        request_id: 'req-1',
        mode: 'scripted',
      }),
    ],
  });
  await drainDisposals(
    db,
    depsOf(db, generator).illustrations,
    { rows: 10, budgetMs: DISPOSAL_BUDGET_MS },
    AbortSignal.abort(),
  );
  assert.equal(
    writes(statements, 'delete from', 'story_illustration_disposal').length,
    0,
  );
});

it('SP-222: a queued disposal holds the id, the request id and the mode, and nothing of the story', async () => {
  const { db, statements } = serverOf({});
  await db.transaction((tx) =>
    queueDisposal(tx, { id: OTHER, requestId: 'req-1' }, 'scripted'),
  );
  const [insert] = writes(
    statements,
    'insert into',
    'story_illustration_disposal',
  );
  assert.ok(insert);
  assert.deepEqual(insert.values.slice(0, 3), [OTHER, 'req-1', 'scripted']);
  assert.ok(!insert.text.includes('story_id'));
  assert.ok(!insert.text.includes('object_key'));
  assert.ok(insert.text.includes('on conflict do nothing'));
});

it('SP-218: a pass reads the oldest first by last attempt (else queueing) then id, and records each attempt before it starts', async () => {
  const generator = generatorWith();
  const requestId = await requestIdOf(generator);
  const { db, statements } = serverOf({
    story_illustration_disposal: [
      rowOf(storyIllustrationDisposal, {
        id: ILLUSTRATION,
        request_id: requestId,
        mode: 'scripted',
      }),
    ],
  });
  const deps = depsOf(db, generator);
  const seen: string[] = [];
  const deleteObject = deps.storage.delete.bind(deps.storage);
  deps.illustrations.storage.delete = (key, signal) => {
    seen.push(
      statements.some((s) =>
        s.text.startsWith('update "story_illustration_disposal"'),
      )
        ? 'attempt recorded'
        : 'attempt not recorded',
    );
    return deleteObject(key, signal);
  };
  await drainDisposals(
    db,
    deps.illustrations,
    { rows: 5, budgetMs: DISPOSAL_BUDGET_MS },
    new AbortController().signal,
  );
  assert.deepEqual(seen, ['attempt recorded']);
  const select = statements.find((s) => s.text.startsWith('select'));
  assert.match(
    select?.text ?? '',
    /order by coalesce\("story_illustration_disposal"\."attempted_at", "story_illustration_disposal"\."created_at"\) asc, "story_illustration_disposal"\."id" asc/u,
  );
  assert.equal(select?.values.at(-1), 5);
});

it('SP-218: the pass stops when its time budget is spent, leaving the rest in place', async () => {
  const generator = generatorWith();
  const requestId = await requestIdOf(generator);
  const { db, statements } = serverOf({
    story_illustration_disposal: [
      rowOf(storyIllustrationDisposal, {
        id: ILLUSTRATION,
        request_id: requestId,
        mode: 'scripted',
      }),
    ],
  });
  await drainDisposals(
    db,
    depsOf(db, generator).illustrations,
    { rows: 5, budgetMs: 0 },
    new AbortController().signal,
  );
  assert.equal(
    writes(statements, 'delete from', 'story_illustration_disposal').length,
    0,
  );
  assert.equal(
    writes(statements, 'update', 'story_illustration_disposal').length,
    0,
  );
});

it('SP-220: a submitted job past its deadline is cancelled once; one with no request id sends nothing', async () => {
  const generator = generatorWith();
  const calls: string[] = [];
  const spy = {
    ...generator,
    cancel: (id: string) => {
      calls.push(id);
      return generator.cancel(id);
    },
  };
  const { db } = serverOf(usageTables());
  const deps = depsOf(db, spy);
  await inActivity(() =>
    cancelJob(deps, illustrationOf({ requestId: 'req-1' })),
  );
  await inActivity(() => cancelJob(deps, illustrationOf({ requestId: null })));
  assert.deepEqual(calls, ['req-1']);
});

it('SP-220: a job with no request id is cancelled without even choosing a generator', async () => {
  const { db, statements } = serverOf({});
  await inActivity(() =>
    cancelJob(depsOf(db, generatorWith()), illustrationOf({ requestId: null })),
  );
  assert.equal(statements.length, 0);
});
