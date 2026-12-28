// Specification: a permitted call runs once and every copy of it gets one answer, from its record
// once it has one (SP-57, SP-204, SP-249, SP-279, SP-283). The repository, the texts and what the
// consumer supplies are stubs.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { z } from 'zod';
import type { LocalToolBinding } from '@offscreen/agents/composition';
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

it('SP-57 the record of a call is read by its turn and effect key, outside any transaction', async () => {
  const { service, done } = serviceOver({ standing: row('applied') });
  assert.deepEqual(await service.find(turn, 'turn:e0'), row('applied'));
  assert.deepEqual(done, ['find turn turn:e0']);
});

it('SP-57 a call runs, is stored with its result under the scope’s lock, and the consumer is told', async () => {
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

it('SP-57 a recorded call is answered from its record and does not run', async () => {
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

it('SP-283 a read recorded without a result runs again', async () => {
  const { service, done } = serviceOver({ standing: row('applied') });
  await service.answer(turn, call, {
    ...given,
    recorded: row('applied'),
    binding: binding(done),
  });
  assert.equal(done[0], 'ran');
  assert.ok(done.includes('attach result-text'));
});

it('SP-204 a result of an erased scope keeps its row without its text, and is not given', async () => {
  const { service, done } = serviceOver({ erased: true });
  const answer = await service.answer(turn, call, {
    ...given,
    binding: binding(done),
  });
  assert.deepEqual(answer.outcome, { kind: 'cancelled', effect: 'applied' });
  assert.ok(done.includes('row applied null'));
});

it('SP-249 a result recorded for a copy that changed nothing is answered from the record already there', async () => {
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

it('SP-279 a lost call that left no row is recorded unknown, without a result', async () => {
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
