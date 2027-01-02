import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { expect, test, vi } from 'vitest';

import { createEvaluationRun } from '../../src/evaluation.module.js';
import { dropLastReply, makeRoot } from '../fixtures/content.js';

/** Plays every case of the root in this process. */
async function playAll(
  root: string,
  openDatabase: () => Promise<TestDatabase>,
  interrupted = new AbortController().signal,
) {
  const run = await createEvaluationRun({
    contentFolder: join(root, 'content'),
    temporalCli: String(process.env.TEMPORAL_CLI),
    logger: { warn: () => undefined, error: () => undefined },
    openDatabase,
    interrupted,
  }).playCases({
    names: [],
    heldOut: false,
    trials: 1,
    file: join(root, 'run.json'),
    interrupted,
  });
  if (run.kind === 'refused') {
    return run;
  }
  const trials = [];
  for await (const { name, end } of run.trials) {
    trials.push({ name, end });
  }
  return trials.toSorted((one, other) => (one.name < other.name ? -1 : 1));
}

// Two trials on a Temporal server of their own.
test(
  'EVL-22 EVL-53 EVL-60 each trial has its own database, which is gone afterwards, also when it broke',
  { timeout: 30_000 },
  async () => {
    const { root, cases } = makeRoot(['bell', 'lamp']);
    dropLastReply(join(cases, 'bell'));
    const opened: string[] = [];

    const trials = await playAll(root, async () => {
      const database = await createTestDatabase();
      opened.push(new URL(database.urls.owner).pathname.slice(1));
      return database;
    });

    expect(trials).toStrictEqual([
      { name: 'bell', end: { kind: 'broken', reason: 'replies_ran_out' } },
      { name: 'lamp', end: { kind: 'played' } },
    ]);
    const { admin, close } = await createTestDatabase();
    const { rows } = await admin
      .query<{ datname: string }>(
        'select datname from pg_database where datname = any($1) or datname = current_database()',
        [opened],
      )
      .finally(close);
    expect(new Set(opened).size).toBe(2);
    expect(rows).toHaveLength(1);
  },
);

// A trial on a Temporal server of its own.
test(
  'EVL-65 EVL-68 an interrupt in the middle of a step ends the run, and nothing goes on after it',
  { timeout: 30_000 },
  async () => {
    const { root } = makeRoot(['bell', 'lamp']);
    const interrupt = new AbortController();
    const interrupts: Promise<void>[] = [];
    const interruptStep = async ({ admin }: TestDatabase) => {
      await vi.waitFor(
        async () => {
          // The other trial interrupted both, and this one's database may be closed already.
          if (interrupt.signal.aborted) {
            return;
          }
          const { rowCount } = await admin.query('select from model_call');
          expect(rowCount).toBe(1);
        },
        { timeout: 10_000, interval: 10 },
      );
      interrupt.abort();
    };

    const trials = await playAll(
      root,
      async () => {
        const database = await createTestDatabase();
        interrupts.push(interruptStep(database));
        return database;
      },
      interrupt.signal,
    );

    await Promise.all(interrupts);
    // A request that is tried again after the run has closed would end the process within this second.
    await setTimeout(1000);

    expect(trials).toStrictEqual(
      ['bell', 'lamp'].map((name) => ({
        name,
        end: { kind: 'broken', reason: 'interrupted' },
      })),
    );
  },
);
