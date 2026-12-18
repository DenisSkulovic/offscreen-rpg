// LIVE-ACTIVATE-01 integrated provider-free qualification. Requires DB_TEST_ADMIN_URL (disposable PG 18); serial.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import {
  authorizeAttempt,
  bindExecution,
  financeTransaction,
  reserveAttempt,
} from '@offscreen/usage/composition';
import { executorRefOf } from '../../../src/legacy/writing/attempts/bind.js';
import { USAGE_SOURCE } from '../../../src/legacy/writing/usage.js';
import {
  closeAttemptOperation,
  createHarness,
  LIVE_ROUTE,
  operationOf,
  type Harness,
} from './launch-admission.harness.js';

const REPO_ROOT = join(__dirname, '../../../../../../..');
const { REFUSAL_STATUS } = z
  .object({ REFUSAL_STATUS: z.record(z.string(), z.number()) })
  .parse(
    createRequire(__filename)(
      join(REPO_ROOT, 'apps/api/dist/src/http/refusal-codes.js'),
    ),
  );

let h: Harness;

before(async () => {
  h = await createHarness('live');
});
after(async () => {
  await h.close();
});

function refused(code: string) {
  return { status: 'refused' as const, code };
}

const RUN = {
  namespace: 'live-activate-qual',
  workflowId: 'wf-dispatch',
  runId: randomUUID(),
};

async function financeCommitted<T>(
  body: (
    tx: Parameters<Parameters<typeof financeTransaction>[1]>[0],
    fin: Parameters<Parameters<typeof financeTransaction>[1]>[1],
  ) => Promise<T>,
): Promise<T> {
  const result = await financeTransaction(h.db, body);
  assert.equal(
    result.status,
    'committed',
    JSON.stringify({ result, errors: h.errors }),
  );
  return (result as { value: T }).value;
}

test('zero sponsored allowance returns insufficient_allowance without custody rows', async () => {
  const who = await h.player('0');
  const q = await h.quote(who);
  const before = await h.counts();
  const result = await h.launch(who, q, {}, { openingPolicy: 'continue' });
  assert.deepEqual(result, refused('insufficient_allowance'));
  assert.deepEqual(await h.counts(), before);
});

test('insufficient_allowance maps to HTTP 402 in the API composer table', () => {
  assert.equal(REFUSAL_STATUS.insufficient_allowance, 402);
});

test('T0 admission opens an unbound Usage operation without usage_attempt rows', async () => {
  const who = await h.player('1000000');
  const q = await h.quote(who);
  const admitted = await h.launch(who, q, {}, { openingPolicy: 'continue' });
  assert.equal(admitted.status, 'admitted');
  const [op] = await h.rows<{
    execution: string | null;
    mode: string;
    purpose: string;
  }>(
    `select execution, mode, purpose from usage_operation order by opened_at desc limit 1`,
  );
  assert.deepEqual(op, {
    execution: null,
    mode: 'live',
    purpose: 'initialization',
  });
  const attempts = await h.rows<{ n: number }>(
    `select count(*)::int as n from usage_attempt`,
  );
  assert.equal(attempts[0]?.n, 0);
  assert.ok(admitted.attemptId);
  await closeAttemptOperation(h, admitted.attemptId);
});

test('exact launch replay returns the same story without a second root operation', async () => {
  const who = await h.player('1000000');
  const q = await h.quote(who);
  const first = await h.launch(who, q, {}, { openingPolicy: 'continue' });
  assert.equal(first.status, 'admitted');
  const second = await h.launch(who, q, {}, { openingPolicy: 'continue' });
  assert.equal(second.status, 'replayed');
  assert.equal(second.storyId, first.storyId);
  const ops = await h.rows<{ n: number }>(
    `select count(*)::int as n from usage_operation where story_id = $1`,
    [first.storyId],
  );
  assert.equal(ops[0]?.n, 1);
  assert.ok(first.attemptId);
  await closeAttemptOperation(h, first.attemptId);
});

test('T1/T2 provider-free dispatch reserves, authorizes once, and leaves custody unresolved without finality', async () => {
  const who = await h.player('1000000');
  const q = await h.quote(who);
  const deps = h.deps();
  const admitted = await h.launch(who, q, deps, { openingPolicy: 'continue' });
  assert.equal(admitted.status, 'admitted');
  assert.ok(admitted.attemptId);
  const op = await operationOf(h, admitted.attemptId);
  const withinCap = 2n;
  const execution = executorRefOf({ ...RUN, runId: randomUUID() });
  const bound = await financeCommitted((tx, fin) =>
    bindExecution(tx, fin, { operationId: op.id, execution }),
  );
  assert.equal(bound.status, 'bound', JSON.stringify(bound));

  const call = (attemptKey: string, amountMicrousd: bigint) => ({
    operationId: op.id,
    execution,
    attemptKey,
    source: USAGE_SOURCE,
    provider: LIVE_ROUTE.providerId,
    item: LIVE_ROUTE.modelId,
    amountMicrousd,
  });
  // More than the operation's cap is never reserved.
  const tooLarge = await financeCommitted((tx, fin) =>
    reserveAttempt(
      tx,
      fin,
      call(`phys-oversize-${String(admitted.attemptId)}`, 600_000n),
    ),
  );
  assert.deepEqual(tooLarge, { status: 'denied', reason: 'envelope_exceeded' });

  const usageAttemptId = await financeCommitted(async (tx, fin) => {
    const reserved = await reserveAttempt(
      tx,
      fin,
      call(`phys-${String(admitted.attemptId)}`, withinCap),
    );
    assert.equal(reserved.status, 'reserved', JSON.stringify(reserved));
    const authorized = await authorizeAttempt(tx, fin, {
      attemptId: reserved.attemptId,
      execution,
    });
    assert.equal(authorized.status, 'authorized', JSON.stringify(authorized));
    return reserved.attemptId;
  });

  // One send per authorization: a repeated authorization authorizes nothing.
  const duplicate = await financeCommitted((tx, fin) =>
    authorizeAttempt(tx, fin, { attemptId: usageAttemptId, execution }),
  );
  assert.deepEqual(duplicate, { status: 'not_reserved' });

  const [attempt] = await h.rows<{
    state: string;
    effectId: string | null;
    costUsd: string | null;
    amountMicrousd: string;
  }>(
    `select state, effect_id as "effectId", cost_usd::text as "costUsd",
            amount_microusd::text as "amountMicrousd"
       from usage_attempt where id = $1`,
    [usageAttemptId],
  );
  assert.deepEqual(attempt, {
    state: 'authorized',
    effectId: null,
    costUsd: null,
    amountMicrousd: String(withinCap),
  });
  const dispatchCount = await h.rows<{ n: number }>(
    `select count(*)::int as n from usage_attempt where operation_id = $1`,
    [op.id],
  );
  assert.equal(dispatchCount[0]?.n, 1);
  await closeAttemptOperation(h, admitted.attemptId);
});
