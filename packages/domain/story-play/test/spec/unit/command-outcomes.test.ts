// Specification: what a command answers when its transaction ends otherwise than planned, and what
// follows its commit (SP-12, SP-39, SP-50, SP-180).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase, type ScriptedAnswer } from '@offscreen/db/testing';
import { StoryCreationRefused } from '@offscreen/stories';
import { afterCommit, runFunded } from '../../../src/commands/run.js';
import { Refused, refuse } from '../../../src/commands/shared.js';
import { configOver } from './illustration-config.js';

/** A finance transaction whose lock and commit the server answers like this. */
const configWith = (
  lock: ScriptedAnswer = [],
  commit: ScriptedAnswer = [],
) => ({
  ...configOver(
    scriptedDatabase([
      {
        statement: "current_setting('lock_timeout')",
        answer: [{ previous: '0' }],
      },
      { statement: 'pg_advisory_xact_lock', answer: lock },
      { statement: /^select set_config/, optional: true },
      { statement: /^commit/i, answer: commit, optional: true },
    ]).db,
  ).config,
  // The real Usage: its own lock and commit are what is answered here.
  usage: undefined,
});
const failing = (error: Error) =>
  runFunded(configWith(), () => Promise.reject(error));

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

it('SP-39 a busy lock, a database error and a lost commit are told apart', async () => {
  const coded = (code: string) =>
    Object.assign(new Error('driver'), { code, severity: 'ERROR' });
  const done = () => Promise.resolve('done');
  await assert.rejects(runFunded(configWith(coded('55P03')), done), {
    name: 'StoryPlayUnavailable',
    message: /busy/,
  });
  await assert.rejects(runFunded(configWith(coded('57014')), done), {
    name: 'StoryPlayUnavailable',
    message: /transaction_failed/,
  });
  await assert.rejects(runFunded(configWith([], coded('08006')), done), {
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
