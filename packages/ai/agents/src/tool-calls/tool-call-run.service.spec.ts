// Specification: a permitted call runs once and every copy of it gets one answer, from its record
// once it has one (AGT-166 to AGT-174). The repository, the texts and what the
// consumer supplies are stubs.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { z } from 'zod';
import type { LocalToolBinding } from '../tools/invocation.types.js';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createTextStore } from '@offscreen/text-versioning/store';
import { ToolCallRunService } from './tool-call-run.service.js';
import type { ToolCallRepository } from './tool-call.repository.js';
import type { RecordedCall } from './tool-call.types.js';

const texts = createTextStore();
const turn = { scopeId: 'scope', turnId: 'turn' };

const call = {
  effectKey: 'turn:e0',
  toolName: 'echo',
  input: { say: 'hi' },
  ordinal: 1,
  toolCallId: 'call',
};

const row = (
  state: string,
  resultTextId: string | null = null,
): RecordedCall => ({
  ...turn,
  effectKey: 'turn:e0',
  tool: 'echo',
  inputDigest: 'digest',
  state,
  resultTextId,
  createdAt: '2026-12-01T00:00:00Z',
  sequence: 1,
});

interface Case {
  /** What the record holds when the result is stored. */
  readonly standing?: RecordedCall;
  readonly stored?: string;
  readonly erased?: boolean;
}

function serviceOver(given: Case = {}) {
  const done: string[] = [];
  const records: Pick<ToolCallRepository, keyof ToolCallRepository> = {
    find: (turnId, effectKey, executor) => {
      done.push(`find ${turnId} ${effectKey}${executor ? ' locked' : ''}`);
      return Promise.resolve(given.standing);
    },
    listByTurn: () => assert.fail('no turn is listed'),
    saveTurn: () => assert.fail('no turn is opened'),
    saveNotInvoked: () => assert.fail('no call is left unrun'),
    save: (_tx, record) => {
      done.push(`row ${record.state} ${String(record.resultTextId)}`);
      return Promise.resolve();
    },
    attachResult: (_tx, _identity, id) =>
      Promise.resolve(void done.push(`attach ${String(id)}`)),
  };
  const { db } = scriptedDatabase();
  const service = new ToolCallRunService(
    db,
    records,
    {
      prepareText: (content: string) => texts.prepareText(content),
      isScopeErased: () => Promise.resolve(given.erased ?? false),
      putText: () => {
        done.push('text');
        return Promise.resolve('result-text');
      },
      readText: () => Promise.resolve(given.stored),
      readTexts: () => assert.fail('no turn is listed'),
    },
    {
      lock: (_tx, scopeId) =>
        Promise.resolve(void done.push(`lock ${scopeId}`)),
      callRecorded: (scopeId) =>
        Promise.resolve(void done.push(`told ${scopeId}`)),
    },
  );
  return { service, done };
}

const binding = (
  done: string[],
  kind: LocalToolBinding['kind'] = 'read',
): LocalToolBinding => ({
  name: 'echo',
  kind,
  definition: { description: 'Echoes.', inputSchema: z.object({}) },
  invoke: () => {
    done.push('ran');
    return Promise.resolve({
      outcome: { kind: 'ok', output: 'hi' },
      disposition: { kind: 'known-no-effect' },
    });
  },
});

const given = {
  recorded: undefined,
  signal: new AbortController().signal,
  withdrawn: false,
};

it('AGT-166 the record of a call is read by its turn and effect key, outside any transaction', async () => {
  const { service, done } = serviceOver({ standing: row('applied') });
  assert.deepEqual(await service.find(turn, 'turn:e0'), row('applied'));
  assert.deepEqual(done, ['find turn turn:e0']);
});

it('AGT-174 a call runs, is stored with its result under the scope’s lock, and the consumer is told', async () => {
  const { service, done } = serviceOver();
  const answer = await service.answer(turn, call, {
    ...given,
    binding: binding(done),
  });
  assert.deepEqual(answer.outcome, { kind: 'ok', output: 'hi' });
  assert.deepEqual(done, [
    'ran',
    'lock scope',
    'find turn turn:e0 locked',
    'text',
    'row applied result-text',
    'told scope',
  ]);
});

it('AGT-166 a recorded call is answered from its record and does not run', async () => {
  const stored = JSON.stringify({ kind: 'ok', output: 'the first' });
  const { service, done } = serviceOver({ stored });
  const answer = await service.answer(turn, call, {
    ...given,
    recorded: row('applied', 'text'),
    binding: binding(done),
  });
  assert.deepEqual(answer, { outcome: { kind: 'ok', output: 'the first' } });
  assert.deepEqual(done, []);
});

it('AGT-169 a read recorded without a result runs again', async () => {
  const { service, done } = serviceOver({ standing: row('applied') });
  await service.answer(turn, call, {
    ...given,
    recorded: row('applied'),
    binding: binding(done),
  });
  assert.equal(done[0], 'ran');
  assert.ok(done.includes('attach result-text'));
});

it('AGT-173 a result of an erased scope keeps its row without its text, and is not given', async () => {
  const { service, done } = serviceOver({ erased: true });
  const answer = await service.answer(turn, call, {
    ...given,
    binding: binding(done),
  });
  assert.deepEqual(answer.outcome, { kind: 'cancelled', effect: 'applied' });
  assert.ok(done.includes('row applied null'));
});

it('AGT-167 a result recorded for a copy that changed nothing is answered from the record already there', async () => {
  const stored = JSON.stringify({ kind: 'ok', output: 'the first' });
  const { service, done } = serviceOver({
    standing: row('applied', 'text'),
    stored,
  });
  const answer = await service.record(turn, call, {
    kind: 'write',
    result: {
      outcome: { kind: 'ok', output: 'late' },
      disposition: { kind: 'known-no-effect' },
    },
  });
  assert.deepEqual(answer.outcome, { kind: 'ok', output: 'the first' });
  assert.ok(!done.includes('text'));
});

it('AGT-170 a lost call that left no row is recorded unknown, without a result', async () => {
  const { service, done } = serviceOver();
  await service.record(turn, call, {
    kind: 'write',
    result: {
      outcome: { kind: 'unknown', recoveryRef: 'turn:e0' },
      disposition: { kind: 'unresolved', recoveryRef: 'turn:e0' },
    },
  });
  assert.ok(done.includes('row unknown null'));
});

it('AGT-168 a copy that did not commit, while the committed one has stored no answer, answers a plain success', async () => {
  const { service } = serviceOver({ standing: row('applied') });
  const answer = await service.record(turn, call, {
    kind: 'write',
    result: {
      outcome: { kind: 'recoverable', code: 'file-exists' },
      disposition: { kind: 'known-no-effect' },
    },
  });
  assert.deepEqual(answer.outcome, { kind: 'ok', output: 'done' });
});

it('AGT-171 a copy stopped from outside before any effect leaves no record and is to run again', async () => {
  const { service, done } = serviceOver();
  const cancelled: LocalToolBinding = {
    ...binding(done, 'write'),
    invoke: () =>
      Promise.resolve({
        outcome: { kind: 'cancelled', effect: 'none' },
        disposition: { kind: 'known-no-effect' },
      }),
  };
  const answer = await service.answer(turn, call, {
    ...given,
    binding: cancelled,
  });
  assert.equal(answer.toRunAgain, true);
  assert.deepEqual(done, ['lock scope', 'find turn turn:e0 locked']);
});

it('AGT-172 a tool that the turn does not have is recorded as not invoked and refused', async () => {
  const { service, done } = serviceOver();
  const answer = await service.answer(turn, call, {
    ...given,
    binding: undefined,
  });
  assert.deepEqual(answer.outcome, {
    kind: 'recoverable',
    code: 'unknown-tool',
  });
  assert.deepEqual(done, [
    'lock scope',
    'find turn turn:e0 locked',
    'row not_invoked null',
  ]);
});
