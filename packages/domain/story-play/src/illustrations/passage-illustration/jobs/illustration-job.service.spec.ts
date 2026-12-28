// Specification: the image job's hooks over a stub record and a stub story: what the package decides
// itself, and what it asks of the story (SP-215, SP-216).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { IllustratedStory } from '../illustration.types.js';
import { IllustrationJobService } from './illustration-job.service.js';

/** A transaction for a service whose own dependencies are stubs. */
const inTx = <T>(work: (tx: Tx) => Promise<T>) =>
  scriptedDatabase().db.transaction(work);
const RECORD = {
  id: 'illustration',
  storyId: 'story',
  passageNumber: 4,
  actorId: 'actor',
  jobId: 'job',
  state: 'pending',
  failure: null,
  createdAt: '2026-06-01T12:00:00.000Z',
  updatedAt: '2026-06-01T12:00:00.000Z',
};

function jobOver(gone = false) {
  const asked: unknown[][] = [];
  const finished: unknown[][] = [];
  const story: IllustratedStory = {
    lock: (_tx, storyId) => {
      asked.push(['lock', storyId]);
      return Promise.resolve();
    },
    admit: (_tx, of) => {
      asked.push(['admit', of]);
      return Promise.resolve('stop');
    },
    readPassageText: (_tx, storyId, passage) => {
      asked.push(['read', storyId, passage]);
      return Promise.resolve('A fox.');
    },
    notify: (storyId) => {
      asked.push(['notify', storyId]);
      return Promise.resolve();
    },
  };
  const job = new IllustrationJobService(
    {
      find: () => Promise.resolve(gone ? undefined : RECORD),
      findStoryId: () => Promise.resolve(gone ? undefined : RECORD.storyId),
      finish: (_tx, id, ended) => {
        finished.push([id, ended]);
        return Promise.resolve();
      },
    },
    story,
  );
  return { job, asked, finished };
}

it('SP-215 SP-216 each hook asks the story of the illustration’s record', async () => {
  const run = jobOver();
  await inTx((tx) => run.job.lock(tx, 'illustration'));
  assert.equal(await inTx((tx) => run.job.admit(tx, 'illustration')), 'stop');
  assert.equal(
    await inTx((tx) => run.job.prompt(tx, 'illustration')),
    'Illustration of this story passage: A fox.',
  );
  await run.job.notify('illustration');
  assert.deepEqual(run.asked, [
    ['lock', 'story'],
    ['admit', { storyId: 'story', passage: 4, actorId: 'actor' }],
    ['read', 'story', 4],
    ['notify', 'story'],
  ]);
});

it('SP-216 the end of a job is recorded on its illustration', async () => {
  const run = jobOver();
  await inTx((tx) => run.job.finish(tx, 'illustration', { kind: 'delivered' }));
  assert.deepEqual(run.finished, [
    ['illustration', { state: 'shown', failure: null }],
  ]);
});

it('SP-216 a record that is gone is gone to the job, and the story is asked nothing', async () => {
  const run = jobOver(true);
  await inTx((tx) => run.job.lock(tx, 'illustration'));
  assert.equal(await inTx((tx) => run.job.admit(tx, 'illustration')), 'gone');
  assert.equal(
    await inTx((tx) => run.job.prompt(tx, 'illustration')),
    undefined,
  );
  await run.job.notify('illustration');
  assert.deepEqual(run.asked, []);
});
