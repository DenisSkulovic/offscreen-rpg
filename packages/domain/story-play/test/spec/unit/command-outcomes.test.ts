// Specification: what a command answers when its transaction ends otherwise than planned, and what
// follows its commit (SP-12, SP-39, SP-50, SP-180).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { StoryCreationRefused } from '@offscreen/stories';
import { afterCommit, runFunded } from '../../../src/commands/run.js';
import { Refused, refuse } from '../../../src/commands/shared.js';
import { configOver } from './illustration-config.js';

const failing = (error: Error) =>
  runFunded(configOver(scriptedDatabase().db).config, () =>
    Promise.reject(error),
  );

it('SP-39 a refusal thrown inside the transaction is answered as its code', async () => {
  assert.deepEqual(await failing(new Refused(refuse('not_found'))), {
    refused: 'not_found',
  });
});

it('SP-12 SP-39 each refusal of the story creation is answered as one of the closed codes', async () => {
  for (const [outcome, refused] of [
    [{ kind: 'copy-first' }, 'profile_unavailable'],
    [{ kind: 'operation-conflict' }, 'start_conflict'],
    [
      { kind: 'not-available', subject: { kind: 'profile' } },
      'profile_unavailable',
    ],
    [
      { kind: 'not-available', subject: { kind: 'reference', position: 0 } },
      'not_found',
    ],
    [{ kind: 'not-available' }, 'not_found'],
  ] as const) {
    assert.deepEqual(await failing(new StoryCreationRefused(outcome)), {
      refused,
    });
  }
});

it('SP-39 an error that is no refusal is not answered as one', async () => {
  await assert.rejects(failing(new Error('a defect')), /a defect/);
});

it('SP-39 a transaction Usage refused and a lost commit are told apart', async () => {
  const done = () => Promise.resolve('done');
  for (const reason of ['busy', 'transaction_failed'] as const) {
    const { config, usage } = configOver(scriptedDatabase().db);
    usage.answer('financeTransaction', { status: 'denied', reason });
    await assert.rejects(runFunded(config, done), {
      name: 'StoryPlayUnavailable',
      message: new RegExp(reason),
    });
  }
  const lost = Object.assign(new Error('driver'), {
    code: '08006',
    severity: 'ERROR',
  });
  const { config } = configOver(
    scriptedDatabase([{ statement: /^commit/i, answer: lost }]).db,
  );
  await assert.rejects(runFunded(config, done), {
    name: 'StoryPlayOutcomeUnknown',
  });
});

it('SP-50 SP-180 a start or a notice that failed after the commit does not fail the command', async (t) => {
  const reported = t.mock.method(console, 'error', () => undefined);
  const down = () => Promise.reject(new Error('down'));
  const { config } = configOver(scriptedDatabase().db, { notify: down });
  await afterCommit({ ...config, startAttempt: down }, 'story', 'attempt');
  assert.deepEqual(
    reported.mock.calls.map(({ arguments: [line] }) => String(line)),
    [
      'story play: attempt attempt was not started',
      'story play: story story was not announced',
    ],
  );
});

it('SP-50 SP-180 a command that admitted an attempt starts it, one that admitted none starts nothing, and both tell the readers', async () => {
  for (const [attempt, expected] of [
    ['attempt', ['start attempt', 'notify story']],
    [undefined, ['notify story']],
  ] as const) {
    const done: string[] = [];
    const { config } = configOver(scriptedDatabase().db, {
      notify: (storyId) => void done.push(`notify ${storyId}`),
    });
    const startAttempt = (attemptId: string) => {
      done.push(`start ${attemptId}`);
      return Promise.resolve();
    };
    await afterCommit({ ...config, startAttempt }, 'story', attempt);
    assert.deepEqual(done, expected);
  }
});
