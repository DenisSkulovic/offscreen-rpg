import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createTestDatabase } from '@offscreen/db/test-database';
import { expect, test } from 'vitest';

import { createEvaluationRun } from '../../src/evaluation.module.js';
import {
  makeRecordFile,
  makeRoot,
  runEvaluate,
  SERVICES,
} from '../fixtures/content.js';

const INSTRUCTIONS = 'You tell the story. Keep every passage short.\n';

/** Plays the one case of the root once in this process with the scripted model, and records it. */
async function record(root: string) {
  const interrupted = new AbortController().signal;
  const run = await createEvaluationRun({
    contentFolder: join(root, 'content'),
    temporalCli: String(process.env.TEMPORAL_CLI),
    logger: { warn: () => undefined, error: () => undefined },
    openDatabase: createTestDatabase,
    interrupted,
  }).playCases({
    names: [],
    heldOut: false,
    trials: 1,
    record: true,
    file: join(root, 'record.json'),
    interrupted,
  });
  if (run.kind === 'refused') {
    return run.refusals;
  }
  const trials = [];
  for await (const { end, problem } of run.trials) {
    trials.push({ end, problem });
  }
  return trials;
}

// Two trials here and two in the command, each command on a Temporal server of its own.
test(
  'EVL-73 EVL-77 EVL-78 EVL-80 a recorded case replays without a model, and misses once a sentence of its instructions changed',
  { timeout: 30_000 },
  async () => {
    const { root, cases } = makeRoot(['lamp']);
    const instructions = join(cases, 'lamp/instructions.md');
    writeFileSync(instructions, INSTRUCTIONS);

    const recorded = await record(root);

    expect(recorded).toStrictEqual([
      { end: { kind: 'played' }, problem: undefined },
    ]);
    expect(readdirSync(join(cases, 'lamp/recordings'))).toStrictEqual([
      '1.json',
    ]);

    const replay = () =>
      runEvaluate(root, ['--replay', '--out', makeRecordFile()], {
        ...SERVICES,
        MODELS_API_KEY: 'planted',
      });

    const same = replay();

    expect(same).toMatchObject({ status: 0, stderr: '' });
    expect(same.stdout).toContain('lamp (trial 1): played\n');

    writeFileSync(instructions, INSTRUCTIONS.replace('short', 'long'));
    const changed = replay();

    expect(changed.status).toBe(1);
    expect(changed.stdout).toMatch(
      /lamp \(trial 1\): broken: not_recorded [0-9a-f]{64}\n/u,
    );
  },
);
