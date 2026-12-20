// Specification: a recovery pass records each attempt's examination just before examining it, also
// when the examination throws, and records nothing for the attempts a stopped pass did not reach
// (SP-116). The database is scripted; the order across passes is proved in recovery-order.integration.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { before, it } from 'node:test';
import {
  readStarterRelease,
  type StarterRelease,
} from '@offscreen/content-packages';
import { scriptedDatabase, type Statement } from '@offscreen/db/testing';
import { recoverAttempts } from '../../../src/attempt/index.js';
import { REPO_ROOT } from '../../fixtures/starter.js';
import { composeStoryPlayConfig } from '../../../src/compose.js';
import { writerRoutesSchema } from '../../../src/schemas/writer-routes.js';

const NOW = '2026-12-20T10:00:00.000Z';

const routes = writerRoutesSchema.parse({
  scripted: {
    providerId: 'scripted',
    modelId: 'scripted/model',
    endpoint: 'https://scripted.invalid/api/v1',
    supplier: 'scripted',
    unitPrices: {
      inputMicrousdPerMillionTokens: '150000',
      outputMicrousdPerMillionTokens: '600000',
    },
    maxOutputTokensPerStep: 1000,
    capMicrousd: { opening: '1000', continuation: '500' },
  },
});

/** A running attempt whose execution the engine is asked about; columns in table order, times as the driver returns them. */
const attempt = (id: string) => ({
  id,
  storyId: '00000000-0000-4000-8000-000000000003',
  stepId: '00000000-0000-4000-8000-000000000001',
  number: 1,
  state: 'running',
  failureReason: null,
  actorId: 'actor',
  operationId: '00000000-0000-4000-8000-000000000002',
  capMicrousd: 500,
  executionRef: `exec-${id}`,
  cancelRequestedAt: null,
  startDeadline: new Date(NOW),
  startedAt: new Date(NOW),
  proposal: null,
  createdAt: new Date(NOW),
  updatedAt: new Date(NOW),
  recoveryExaminedAt: new Date(NOW),
});

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

let release: StarterRelease;
before(async () => {
  release = await readStarterRelease(join(REPO_ROOT, 'content/starter'));
});

/** A pass over attempts A and B; `examine` answers the engine's lookup for each. */
function pass(
  examine: (attemptId: string) => Promise<'running'>,
  signal?: AbortSignal,
) {
  const events: string[] = [];
  const { db, statements } = scriptedDatabase((statement: Statement) => {
    if (statement.text.startsWith('update')) {
      events.push(`mark ${String(statement.values.at(-1))}`);
      return { rows: [], rowCount: 1 };
    }
    return [attempt(A), attempt(B)];
  });
  const config = composeStoryPlayConfig({
    db,
    release,
    routes,
    deployment: 'development',
    startAttempt: () => Promise.resolve(),
    notify: () => undefined,
    clock: () => new Date(NOW),
  });
  const outcome = recoverAttempts({
    config,
    lookupExecution: ({ attemptId }) => {
      events.push(`examine ${attemptId}`);
      return examine(attemptId);
    },
    startAttempt: () => Promise.resolve(),
    ...(signal === undefined ? {} : { signal }),
  });
  return { outcome, events, statements };
}

it('SP-116 the pass takes non-final attempts least recently examined first, ties by id', async () => {
  const { outcome, statements } = pass(() => Promise.resolve('running'));
  await outcome;
  const select = statements[0]?.text ?? '';
  assert.match(
    select,
    /order by "story_attempt"\."recovery_examined_at" asc, "story_attempt"\."id" asc limit/,
  );
  assert.match(select, /"story_attempt"\."state" in \(/);
});

it('SP-116 each examination is recorded just before it, also when it throws', async () => {
  const { outcome, events, statements } = pass((id) =>
    id === A
      ? Promise.reject(new Error('lookup failed'))
      : Promise.resolve('running'),
  );
  await assert.rejects(outcome, AggregateError);
  assert.deepEqual(events, [
    `mark ${A}`,
    `examine ${A}`,
    `mark ${B}`,
    `examine ${B}`,
  ]);
  const mark = statements.find((s) => s.text.startsWith('update'))?.text ?? '';
  assert.match(mark, /set "recovery_examined_at" = now\(\)/);
});

it('SP-116 a pass that stops records nothing for the attempts it did not reach', async () => {
  const controller = new AbortController();
  const { outcome, events } = pass(() => {
    controller.abort();
    return Promise.resolve('running');
  }, controller.signal);
  await outcome;
  assert.deepEqual(events, [`mark ${A}`, `examine ${A}`]);
});
