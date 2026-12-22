// Specification: what a recovery pass does with an attempt it may not end yet (SP-110, SP-111,
// SP-112, SP-113). The database is scripted; what a pass writes is proved in the integration tests.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import {
  DEFAULT_RECOVERY_LIMITS,
  recoverAttempts,
} from '../../../src/attempt/recovery.js';
import { ATTEMPT_RUN_TIMEOUT_MS } from '../../../src/attempt/recovery-decision.js';
import { storyAttempt } from '../../../src/db/tables/index.js';
import { configOver } from './illustration-config.js';
import { NOW } from './illustration-fixtures.js';

const ID = '00000000-0000-4000-8000-00000000000a';
const MINUTE = 60_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

/** One pass over this attempt; the script refuses any statement but the pass's own two. */
async function pass(
  attempt: Record<string, unknown>,
  answer: 'running' | 'ended' | 'unknown',
  limits = DEFAULT_RECOVERY_LIMITS,
) {
  const { db } = scriptedDatabase([
    { statement: 'set "recovery_examined_at" = now()', times: 1 },
    {
      statement: 'from "story_attempt" where "story_attempt"."state" in',
      values: [limits.rows],
      answer: storedRows([
        storedRow(storyAttempt, {
          id: ID,
          state: 'running',
          operation_id: '00000000-0000-4000-8000-000000000002',
          execution_ref: 'exec',
          start_deadline: ago(0),
          updated_at: ago(0),
          ...attempt,
        }),
      ]),
    },
  ]);
  const started: string[] = [];
  const asked: unknown[] = [];
  await recoverAttempts({
    config: configOver(db).config,
    limits,
    lookupExecution: (execution) => {
      asked.push(execution);
      return Promise.resolve(answer);
    },
    startAttempt: (attemptId) => {
      started.push(attemptId);
      return Promise.resolve();
    },
  });
  return { started, asked };
}

it('SP-110 an admitted attempt within its start deadline is started, without asking the engine', async () => {
  const { started, asked } = await pass(
    { state: 'admitted', execution_ref: null, start_deadline: ago(-MINUTE) },
    'running',
  );
  assert.deepEqual(started, [ID]);
  assert.deepEqual(asked, []);
});

it('SP-113 one past its deadline is neither started nor failed without proof that nothing ran it', async () => {
  const admitted = { state: 'admitted', execution_ref: null };
  for (const answer of ['running', 'unknown'] as const) {
    const { started, asked } = await pass(
      { ...admitted, updated_at: ago(ATTEMPT_RUN_TIMEOUT_MS) },
      answer,
    );
    assert.deepEqual(started, [], answer);
    assert.deepEqual(asked, [{ attemptId: ID, executionRef: null }]);
  }
});

it('SP-111 an execution the engine does not know is not ended before its run timeout', async () => {
  for (const state of ['running', 'sealed']) {
    const { asked } = await pass(
      { state, updated_at: ago(ATTEMPT_RUN_TIMEOUT_MS - MINUTE) },
      'unknown',
    );
    assert.deepEqual(asked, [{ attemptId: ID, executionRef: 'exec' }], state);
  }
});

it('SP-110 a sealed attempt no execution ran is left alone, and the engine is not asked', async () => {
  const { asked, started } = await pass(
    { state: 'sealed', execution_ref: null },
    'ended',
  );
  assert.deepEqual([asked, started], [[], []]);
});

it('SP-114 a pass takes no more attempts than its bound', async () => {
  const { asked } = await pass({}, 'running', {
    ...DEFAULT_RECOVERY_LIMITS,
    rows: 3,
  });
  assert.equal(asked.length, 1);
});

it('SP-112 a held attempt that carries a seal is left to be published', async () => {
  const { asked, started } = await pass(
    { state: 'held', proposal: { text: 'sealed' } },
    'ended',
  );
  assert.deepEqual([asked, started], [[], []]);
});
