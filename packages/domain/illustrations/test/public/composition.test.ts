// Specification: what the two factories compose, over a scripted database: the services read and
// write the illustration records (IL-1, IL-5, IL-6, IL-7, IL-10, IL-12, IL-18).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { scriptedDatabase, storedRows } from '@offscreen/db/testing';
import { fakeUsage } from '@offscreen/usage/testing';
import {
  createIllustrationJobConsumer,
  createIllustrationServices,
} from '../../src/index.js';

const clock = () => new Date('2026-06-01T12:00:00.000Z');

function servicesOver(statements: Parameters<typeof scriptedDatabase>[0]) {
  const scripted = scriptedDatabase(statements);
  const { records } = createIllustrationServices({
    db: scripted.db,
    clock,
    operations: fakeUsage().services.operations,
    imageJobs: {
      quote: () => ({
        quoteMicrousd: 1n,
        allocation: {
          source: 'image',
          provider: 'scripted',
          item: 'scripted/image',
          maxMicrousd: 1n,
        },
      }),
      open: () => Promise.resolve('job'),
      read: () => Promise.resolve('not_found'),
      startPending: () => Promise.resolve(),
      queueDisposals: () => Promise.resolve(),
    },
    routes: {},
  });
  return { ...scripted, records };
}

it('IL-1 IL-5 IL-6 IL-12 IL-18 IL-36 the composed records read a passage’s illustrations and delete a story’s', async () => {
  const run = servicesOver([
    {
      statement: /^select .* from "story_illustration_offer" where/,
      values: ['story', 4],
      answer: storedRows([]),
    },
    {
      statement: /^select .* from "story_illustration" inner join .* limit/,
      answer: storedRows([]),
    },
    {
      statement: /^select .* from "story_illustration" inner join /,
      answer: storedRows([]),
    },
    {
      statement: /^delete from "story_illustration"/,
      values: ['story'],
      answer: storedRows([]),
    },
    {
      statement: /^delete from "story_illustration_offer"/,
      values: ['story'],
    },
  ]);
  const at = { storyId: 'story', passage: 4, mode: 'scripted' } as const;
  await run.db.transaction(async (tx) => {
    assert.equal(await run.records.find(tx, at), undefined);
    assert.equal(await run.records.findShownJob(tx, 'story', 4), undefined);
    await run.records.eraseScope(tx, 'story');
  });
});

it('IL-7 IL-10 IL-18 the composed job consumer finds its record, and ends only a pending one', async () => {
  const { db, statements } = scriptedDatabase([
    {
      statement: /^select .* from "story_illustration" where/,
      values: ['illustration'],
      answer: storedRows([]),
    },
    {
      statement: /^update "story_illustration" set/,
    },
  ]);
  const job = createIllustrationJobConsumer({
    db,
    clock,
    story: {
      lock: () => assert.fail('no record, no story'),
      admit: () => assert.fail('no record, no story'),
      readScene: () => assert.fail('no record, no story'),
      notify: () => assert.fail('no record, no story'),
    },
    describer: { describe: () => assert.fail('nothing to describe') },
  });
  await job.notify('illustration');
  await db.transaction((tx) =>
    job.finish(tx, 'illustration', { kind: 'delivered' }),
  );
  const update = statements.find((s) => s.text.startsWith('update'));
  assert.ok(update?.values.includes('pending'));
});
