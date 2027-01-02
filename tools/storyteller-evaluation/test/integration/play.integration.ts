import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { RunRecordClient } from '../../src/run/run-record.client.js';
import {
  dropLastReply,
  makeListeningCli,
  makeRecordFile,
  makeRoot,
  REPOSITORY,
  runEvaluate,
  SERVICES,
  startEvaluate,
  WARNING,
} from '../fixtures/content.js';

// A process with a Temporal server.
test(
  'EVL-25 EVL-36 EVL-50 EVL-61 EVL-64 a broken case and a missed expectation fail the command',
  { timeout: 30_000 },
  () => {
    const { root, cases } = makeRoot(['bell', 'lamp', 'tower']);
    dropLastReply(join(cases, 'bell'));
    const content = join(cases, 'lamp/case.json');
    writeFileSync(
      content,
      readFileSync(content, 'utf8').replace('"value": "BAH"', '"value": "Bah"'),
    );
    const args = ['--case', 'bell', '--case', 'lamp', '--trials', '1'];
    const file = makeRecordFile();

    const result = runEvaluate(root, [...args, '--out', file], SERVICES);

    expect(result.status).toBe(1);
    expect(result.stdout.split('\n').toSorted()).toStrictEqual(
      [
        '',
        WARNING.trimEnd(),
        'bell (trial 1): broken: replies_ran_out',
        'lamp (trial 1): played',
        'lamp (trial 1): missed expectation 1 (prompt equals)',
        `record: ${file} (complete, partial)`,
      ].toSorted(),
    );
    // Not a checkout of Git.
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      commit: 'not recorded',
      changed: 'not recorded',
    });
  },
);

// A process with a Temporal server.
test(
  'EVL-34 EVL-64 a missed expectation alone fails the command, and the file of a record is refused the second time',
  { timeout: 30_000 },
  () => {
    const { root, cases } = makeRoot(['lamp']);
    const content = join(cases, 'lamp/case.json');
    writeFileSync(
      content,
      readFileSync(content, 'utf8').replace('"value": "BAH"', '"value": "Bah"'),
    );
    const file = makeRecordFile();
    const args = ['--trials', '1', '--out', file];

    const result = runEvaluate(root, args, SERVICES);
    const again = runEvaluate(root, args, SERVICES);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      'lamp (trial 1): missed expectation 1 (prompt equals)',
    );
    expect(again).toStrictEqual({
      status: 1,
      stdout: '',
      stderr: `${file}: exists already\n`,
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
    const running = startEvaluate(REPOSITORY, ['--out', makeRecordFile()], {
      ...SERVICES,
      TEMPORAL_CLI: command,
    });
    const told: string[] = [];
    running.stdout.on('data', (chunk) => told.push(String(chunk)));
    await once(running.stdout, 'data');

    running.kill('SIGINT');
    const ended: unknown[] = await once(running, 'close');

    expect(ended).toStrictEqual([1, null]);
    expect(told.join('')).toMatch(/^[^\n]*\nrecord: \S+ \(incomplete\)\n$/u);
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

test('EVL-34 a file that exists is never overwritten by a record', async () => {
  const file = makeRecordFile();
  const records = new RunRecordClient(REPOSITORY);
  await records.writeNew(file, 'first');

  const again = records.writeNew(file, 'second');

  await expect(again).rejects.toThrow('EEXIST');
  expect(await records.isTaken(file)).toBe(true);
  expect(await records.isTaken(`${file}.other`)).toBe(false);
  expect(readFileSync(file, 'utf8')).toBe('first');
});
