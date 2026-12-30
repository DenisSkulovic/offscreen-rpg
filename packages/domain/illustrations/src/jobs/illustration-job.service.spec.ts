// Specification: the image job's hooks over a stub record and a stub story: what the package decides
// itself, and what it asks of the story and the describer (IL-7 to IL-10).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type {
  IllustratedStory,
  PassageDescriber,
  Scene,
} from '../records/illustration.types.js';
import { IllustrationJobService } from './illustration-job.service.js';

/** A transaction for a service whose own dependencies are stubs. */
const inTx = <T>(work: (tx: Tx) => Promise<T>) =>
  scriptedDatabase().db.transaction(work);
const RECORD = {
  id: 'illustration',
  storyId: 'story',
  passageNumber: 4,
  offerNumber: null,
  actorId: 'actor',
  jobId: 'job',
  state: 'pending',
  failure: null,
  createdAt: '2026-06-01T12:00:00.000Z',
  updatedAt: '2026-06-01T12:00:00.000Z',
};

const SCENE: Scene = { mode: 'scripted', text: 'A fox.', premise: 'A wood.' };
const CALL = {
  operationId: 'operation',
  execution: 'image-job:1',
  deadline: new Date('2026-06-01T12:08:00.000Z'),
};
const { signal } = new AbortController();

function jobOver({
  gone = false,
  scene = SCENE,
  admission = 'stop',
  offerNumber = null,
  stored,
}: {
  offerNumber?: number | null;
  stored?: string;
  gone?: boolean;
  scene?: Scene | 'none';
  admission?: 'continue' | 'stop' | 'gone';
} = {}) {
  const described: Parameters<PassageDescriber['describe']>[] = [];
  const asked: unknown[][] = [];
  const finished: unknown[][] = [];
  const story: IllustratedStory = {
    lock: (_tx, storyId) => {
      asked.push(['lock', storyId]);
      return Promise.resolve();
    },
    admit: (_tx, of) => {
      asked.push(['admit', of]);
      return Promise.resolve(admission);
    },
    readScene: (storyId, passage) => {
      asked.push(['read', storyId, passage]);
      return Promise.resolve(scene === 'none' ? undefined : scene);
    },
    notify: (storyId) => {
      asked.push(['notify', storyId]);
      return Promise.resolve();
    },
  };
  const record = { ...RECORD, offerNumber };
  const prompts: unknown[] = [];
  const job = new IllustrationJobService(
    {
      find: () => Promise.resolve(gone ? undefined : record),
      findCommitted: () => Promise.resolve(gone ? undefined : record),
      finish: (_tx, id, ended) => {
        finished.push([id, ended]);
        return Promise.resolve();
      },
    },
    story,
    {
      describe: (...given) => {
        described.push(given);
        return Promise.resolve('Illustration. A fox.');
      },
    },
    {
      findPrompt: (at) => {
        prompts.push(at);
        return Promise.resolve(stored);
      },
    },
  );
  return { job, asked, finished, described, prompts };
}

it('IL-7 each hook asks the story of the illustration’s record', async () => {
  const run = jobOver();
  await inTx((tx) => run.job.lock(tx, 'illustration'));
  assert.equal(await inTx((tx) => run.job.admit(tx, 'illustration')), 'stop');
  assert.equal(
    await run.job.prompt('illustration', CALL, signal),
    'Illustration. A fox.',
  );
  await run.job.notify('illustration');
  assert.deepEqual(run.asked, [
    ['lock', 'story'],
    ['admit', { storyId: 'story', passage: 4, actorId: 'actor' }],
    ['read', 'story', 4],
    ['notify', 'story'],
  ]);
});

it('IL-9 IL-10 the end of a job is recorded on its illustration', async () => {
  const run = jobOver();
  await inTx((tx) => run.job.finish(tx, 'illustration', { kind: 'delivered' }));
  assert.deepEqual(run.finished, [
    ['illustration', { state: 'shown', failure: null }],
  ]);
});

it('IL-7 a record that is gone is gone to the job, and the story is asked nothing', async () => {
  const run = jobOver({ gone: true });
  await inTx((tx) => run.job.lock(tx, 'illustration'));
  assert.equal(await inTx((tx) => run.job.admit(tx, 'illustration')), 'gone');
  assert.equal(await run.job.prompt('illustration', CALL, signal), undefined);
  await run.job.notify('illustration');
  assert.deepEqual([run.asked, run.described], [[], []]);
});

it('IL-8 the scene is described on the call of the job, and paid only while the job may go on', async () => {
  for (const [admission, admitted] of [
    ['continue', true],
    ['stop', false],
    ['gone', false],
  ] as const) {
    const run = jobOver({ admission });
    await run.job.prompt('illustration', CALL, signal);
    const [scene, call, given] = run.described[0] ?? assert.fail('no call');
    const { admit, ...what } = scene;
    assert.deepEqual(what, { ...SCENE, storyId: 'story', passage: 4 });
    assert.deepEqual([call, given], [CALL, signal]);
    assert.equal(await inTx(admit), admitted);
  }
});

it('IL-8 a passage with no text to describe has no description, and nothing is asked for one', async () => {
  const run = jobOver({ scene: 'none' });
  assert.equal(await run.job.prompt('illustration', CALL, signal), undefined);
  assert.deepEqual(run.described, []);
});

it('IL-32 the generator is asked for the stored prompt, unchanged, and no text model is called', async () => {
  const run = jobOver({
    offerNumber: 2,
    stored: '  A fox, seen from behind. ',
  });
  assert.equal(
    await run.job.prompt('illustration', CALL, signal),
    '  A fox, seen from behind. ',
  );
  assert.deepEqual(run.prompts, [{ storyId: 'story', passage: 4, number: 2 }]);
  assert.deepEqual([run.asked, run.described], [[], []]);
});

it('IL-8 an offer without a stored prompt is described from the passage', async () => {
  const run = jobOver({ offerNumber: 1 });
  assert.equal(
    await run.job.prompt('illustration', CALL, signal),
    'Illustration. A fox.',
  );
  assert.equal(run.described.length, 1);
});

// Not built.
it.todo(
  'IL-48 from C3 on a job without a stored prompt ends unsent and its illustration fails',
);
