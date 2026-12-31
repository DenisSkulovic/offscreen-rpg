// Specification: the image job's hooks over a stub record and a stub story: what the package decides
// itself, and what it asks of the story (IL-7, IL-9, IL-10, IL-32, IL-48).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { IllustratedStory } from '../records/illustration.types.js';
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

function jobOver({
  gone = false,
  admission = 'stop',
  offerNumber = null,
  stored,
}: {
  offerNumber?: number | null;
  stored?: string;
  gone?: boolean;
  admission?: 'continue' | 'stop' | 'gone';
} = {}) {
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
      findPrompt: (at) => {
        prompts.push(at);
        return Promise.resolve(stored);
      },
    },
  );
  return { job, asked, finished, prompts };
}

it('IL-7 each hook asks the story of the illustration’s record', async () => {
  const run = jobOver();
  await inTx((tx) => run.job.lock(tx, 'illustration'));
  assert.equal(await inTx((tx) => run.job.admit(tx, 'illustration')), 'stop');
  await run.job.notify('illustration');
  assert.deepEqual(run.asked, [
    ['lock', 'story'],
    ['admit', { storyId: 'story', passage: 4, actorId: 'actor' }],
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
  assert.equal(await run.job.prompt('illustration'), undefined);
  await run.job.notify('illustration');
  assert.deepEqual(run.asked, []);
});

it('IL-32 the generator is asked for the stored prompt, unchanged, and the story is asked nothing', async () => {
  const run = jobOver({
    offerNumber: 2,
    stored: '  A fox, seen from behind. ',
  });
  assert.equal(
    await run.job.prompt('illustration'),
    '  A fox, seen from behind. ',
  );
  assert.deepEqual(run.prompts, [{ storyId: 'story', passage: 4, number: 2 }]);
  assert.deepEqual(run.asked, []);
});

it.each([
  ['without the number of an offer', null],
  ['of an offer without words', 1],
])(
  'IL-48 a job %s has nothing to be drawn, and the story is asked nothing',
  async (_name, offerNumber) => {
    const run = jobOver({ offerNumber });
    assert.equal(await run.job.prompt('illustration'), undefined);
    assert.deepEqual(run.asked, []);
  },
);
