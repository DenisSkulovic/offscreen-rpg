import { once } from 'node:events';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import {
  dropLastReply,
  makeRoot,
  REPOSITORY,
  runEvaluate,
  startEvaluate,
} from '../fixtures/content.js';

const WARNING =
  'The answers were invented: this shows that the cases can be played, and nothing about the writing.\n';
const { PATH, DB_TEST_ADMIN_URL, DB_TEST_MIGRATIONS, TEMPORAL_CLI } =
  process.env;
const SERVICES = { PATH, DB_TEST_ADMIN_URL, DB_TEST_MIGRATIONS, TEMPORAL_CLI };

/** A Temporal CLI that first writes down its process and the names of the variables that it was started with. */
function makeListeningCli(folder: string) {
  const command = join(folder, 'temporal');
  const names = join(folder, 'names');
  const id = join(folder, 'id');
  writeFileSync(
    command,
    [
      '#!/bin/sh',
      `echo $$ > ${id}`,
      `tr '\\0' '\\n' < /proc/$$/environ | cut -d= -f1 | sort > ${names}`,
      `exec ${String(TEMPORAL_CLI)} "$@"`,
    ].join('\n'),
  );
  chmodSync(command, 0o755);
  return {
    command,
    readNames: () => readFileSync(names, 'utf8').split('\n'),
    readId: () => Number(readFileSync(id, 'utf8')),
  };
}

// A process with a Temporal server, and every step of the committed cases.
test(
  'EVL-24 EVL-27 EVL-28 EVL-37 the committed cases are played, whatever the shell holds',
  { timeout: 30_000 },
  () => {
    const { root } = makeRoot([]);
    const { command, readNames } = makeListeningCli(root);

    const result = runEvaluate(REPOSITORY, [], {
      ...SERVICES,
      TEMPORAL_CLI: command,
      MODELS_API_KEY: 'planted',
      MODELS_SCRIPT_MODULE: '/nowhere.js',
      WRITER_ROUTES: '{}',
    });

    expect(result).toStrictEqual({
      status: 0,
      stdout: `${WARNING}lamp-goes-out: played\nlong-callback: played\none-word-story: played\n`,
      stderr: '',
    });
    expect(readNames().filter((name) => name !== '')).toStrictEqual([
      'DB_TEST_ADMIN_URL',
      'DB_TEST_MIGRATIONS',
      'PATH',
      'TEMPORAL_CLI',
      'TEMPORAL_VERSION_CHECK_DISABLED',
    ]);
  },
);

// A process with a Temporal server.
test(
  'EVL-25 EVL-36 EVL-50 a broken case that is chosen alone fails the command',
  { timeout: 30_000 },
  () => {
    const { root, cases } = makeRoot(['bell', 'lamp']);
    dropLastReply(join(cases, 'bell'));

    const result = runEvaluate(root, ['--case', 'bell'], SERVICES);

    expect(result).toMatchObject({
      status: 1,
      stdout: `${WARNING}bell: broken: replies_ran_out\n`,
    });
  },
);

// A process with a Temporal server.
test(
  'EVL-64 a missed expectation alone fails the command',
  { timeout: 30_000 },
  () => {
    const { root, cases } = makeRoot(['lamp']);
    const content = join(cases, 'lamp/case.json');
    writeFileSync(
      content,
      readFileSync(content, 'utf8').replace('"value": "BAH"', '"value": "Bah"'),
    );

    const result = runEvaluate(root, [], SERVICES);

    expect(result).toMatchObject({
      status: 1,
      stdout: `${WARNING}lamp: played\nlamp: missed expectation 1 (prompt equals)\n`,
    });
  },
);

test('EVL-67 a run without a Temporal CLI is refused by the name of the setting', () => {
  const result = runEvaluate(REPOSITORY, [], {
    ...SERVICES,
    TEMPORAL_CLI: undefined,
  });

  expect(result).toStrictEqual({
    status: 1,
    stdout: '',
    stderr: 'TEMPORAL_CLI: is not set\n',
  });
});

// A process with a Temporal server, interrupted when it says that it begins.
test(
  'EVL-68 a run that is interrupted plays no further case, fails and leaves no Temporal server',
  { timeout: 30_000 },
  async () => {
    const { root } = makeRoot([]);
    const { command, readId } = makeListeningCli(root);
    const running = startEvaluate(REPOSITORY, {
      ...SERVICES,
      TEMPORAL_CLI: command,
    });
    const told: string[] = [];
    running.stdout.on('data', (chunk) => told.push(String(chunk)));
    await once(running.stdout, 'data');

    running.kill('SIGINT');
    const ended: unknown[] = await once(running, 'close');

    expect(ended).toStrictEqual([1, null]);
    expect(told.join('')).toBe(WARNING);
    expect(() => process.kill(readId(), 0)).toThrow('ESRCH');
  },
);

test('EVL-57 a run of an unknown case is refused before anything is played', () => {
  const result = runEvaluate(REPOSITORY, ['--case', 'bell'], SERVICES);

  expect(result).toStrictEqual({
    status: 1,
    stdout: '',
    stderr: 'bell: no case has this name\n',
  });
});
