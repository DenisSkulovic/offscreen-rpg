import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect } from 'vitest';

import {
  answerSchema,
  evaluationCaseSchema,
} from '../../src/cases/case.schema.js';
import {
  listCases,
  listOpenHalf,
  makeListeningCli,
  makeRecordFile,
  makeRoot,
  REPOSITORY,
  runEvaluate,
  SERVICES,
  WARNING,
} from './content.js';

/** What the record holds of each trial: every scripted reply is a call of 4 and 3 tokens and 1 microdollar. */
function toFacts(name: string) {
  const folder = join(REPOSITORY, 'content/storyteller-evaluation/cases', name);
  const read = (file: string): unknown =>
    JSON.parse(readFileSync(join(folder, file), 'utf8'));
  const calls = [
    ...evaluationCaseSchema
      .parse(read('case.json'))
      .history.map(({ replies }) => replies),
    ...answerSchema.parse(read('answers/meets.json')),
  ].flat().length;
  return {
    case: name,
    model: 'evaluation/scripted',
    calls,
    tokens: { input: 4 * calls, output: 3 * calls },
    costMicrousd: String(calls),
  };
}

/**
 * Plays one half of the open cases with the built command, in a shell that holds more than it may
 * see, and gives what it told beside what it has to tell.
 */
export function playOpenHalf(half: 0 | 1) {
  const names = listOpenHalf(half);
  const { root } = makeRoot([]);
  const { command, readNames } = makeListeningCli(root);
  const file = makeRecordFile();

  const { status, stdout, stderr } = runEvaluate(
    REPOSITORY,
    ['--out', file, ...names.flatMap((name) => ['--case', name])],
    {
      ...SERVICES,
      TEMPORAL_CLI: command,
      MODELS_API_KEY: 'planted',
      MODELS_SCRIPT_MODULE: '/nowhere.js',
      WRITER_ROUTES: '{}',
    },
  );

  const lines = stdout.split('\n').filter((line) => line !== '');
  return {
    told: {
      status,
      stderr,
      warning: `${lines[0] ?? ''}\n`,
      leftOut: lines[1],
      trials: lines.slice(2, -1).toSorted(),
      last: lines.at(-1),
      record: JSON.parse(readFileSync(file, 'utf8')) as unknown,
      seen: readNames().filter((name) => name !== ''),
    },
    expected: {
      status: 0,
      stderr: '',
      warning: WARNING,
      leftOut: `left out, held out: ${listCases(true).join(', ')}`,
      trials: names
        .flatMap((name) =>
          [1, 2, 3].map((trial) => `${name} (trial ${String(trial)}): played`),
        )
        .toSorted(),
      last: `record: ${file} (complete, partial)`,
      record: expect.objectContaining({
        commit: execFileSync('git', ['rev-parse', 'HEAD'], {
          encoding: 'utf8',
        }).trim(),
        plan: { cases: names, heldOut: false, trials: 3, replay: false },
        complete: true,
        partial: true,
        results: names
          .flatMap((name) => [name, name, name])
          .map((name) => expect.objectContaining(toFacts(name)) as unknown),
      }) as unknown,
      seen: [
        'DB_TEST_ADMIN_URL',
        'DB_TEST_MIGRATIONS',
        'PATH',
        'TEMPORAL_CLI',
        'TEMPORAL_VERSION_CHECK_DISABLED',
      ],
    },
  };
}
