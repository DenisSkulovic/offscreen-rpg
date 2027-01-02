import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import {
  makeListeningCli,
  makeRecordFile,
  makeRoot,
  REPOSITORY,
  runEvaluate,
  SERVICES,
  WARNING,
} from '../fixtures/content.js';

const CASES = join(REPOSITORY, 'content/storyteller-evaluation/cases');

// The CI run over the open cases: a process with a Temporal server, and three trials of every case.
test(
  'EVL-24 EVL-27 EVL-28 EVL-30 EVL-34 EVL-37 EVL-49 EVL-64 every open case is played and judged three times, whatever the shell holds',
  { timeout: 30_000 },
  () => {
    const { root } = makeRoot([]);
    const { command, readNames } = makeListeningCli(root);
    const file = makeRecordFile();
    const open = readdirSync(CASES).filter(
      (name) =>
        !readFileSync(join(CASES, name, 'case.json'), 'utf8').includes(
          '"heldOut": true',
        ),
    );

    const result = runEvaluate(REPOSITORY, ['--out', file], {
      ...SERVICES,
      TEMPORAL_CLI: command,
      MODELS_API_KEY: 'planted',
      MODELS_SCRIPT_MODULE: '/nowhere.js',
      WRITER_ROUTES: '{}',
    });

    expect({ status: result.status, stderr: result.stderr }).toStrictEqual({
      status: 0,
      stderr: '',
    });
    const lines = result.stdout.split('\n').filter((line) => line !== '');
    expect(`${lines[0] ?? ''}\n`).toBe(WARNING);
    expect(lines.at(-1)).toBe(`record: ${file} (complete)`);
    expect(lines.slice(1, -1).toSorted()).toStrictEqual(
      open
        .flatMap((name) =>
          [1, 2, 3].map((trial) => `${name} (trial ${String(trial)}): played`),
        )
        .toSorted(),
    );
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      commit: execFileSync('git', ['rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim(),
      plan: { trials: 3 },
      complete: true,
      partial: false,
    });
    // Two calls of the setup and one of the opening, each of 4 and 3 tokens and 1 microdollar.
    expect(JSON.parse(readFileSync(file, 'utf8'))).toHaveProperty(
      'results',
      expect.arrayContaining([
        expect.objectContaining({
          case: 'one-word-story',
          model: 'evaluation/scripted',
          calls: 3,
          tokens: { input: 12, output: 9 },
          costMicrousd: '3',
        }),
      ]),
    );
    expect(readNames().filter((name) => name !== '')).toStrictEqual([
      'DB_TEST_ADMIN_URL',
      'DB_TEST_MIGRATIONS',
      'PATH',
      'TEMPORAL_CLI',
      'TEMPORAL_VERSION_CHECK_DISABLED',
    ]);
  },
);
