// LIVE-ACTIVATE-01 integrated provider-free qualification. Requires DB_TEST_ADMIN_URL (disposable PG 18); serial.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import {
  authorizeDispatch,
  bindRun,
  financeTransaction,
  reserveAttempt,
  type AttemptBinding,
  type Quote,
} from '@offscreen/usage/composition';
import type { LaunchDeps } from '../../src/commands/launch.js';
import { storyPlayTrustedContext } from '../../src/writing/usage.js';
import {
  canonicalDigest,
  closeAttemptOperation,
  operationOf,
  liveWriterAuthority,
  type Harness,
} from './launch-admission.harness.js';
import {
  createLiveActivateHarness,
  LIVE_POLICY,
  LIVE_ROUTE,
  type LiveActivateHarness,
} from './live-activate.harness.js';

const asHarness = (h: LiveActivateHarness) => h as unknown as Harness;

const REPO_ROOT = join(__dirname, '../../../../../..');
const { REFUSAL_STATUS } = createRequire(__filename)(
  join(REPO_ROOT, 'apps/api/dist/src/http/refusal-codes.js'),
) as { REFUSAL_STATUS: Record<string, number> };

let h: LiveActivateHarness;

before(async () => {
  h = await createLiveActivateHarness();
});
after(async () => {
  await h?.close();
});

function refused(code: string) {
  return { status: 'refused' as const, code };
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

const RUN = {
  namespace: 'live-activate-qual',
  workflowId: 'wf-dispatch',
  runId: randomUUID(),
};

async function financeCommitted<T>(
  deps: LaunchDeps,
  body: (
    tx: Parameters<Parameters<typeof financeTransaction>[1]>[0],
    fin: Parameters<Parameters<typeof financeTransaction>[1]>[1],
    context: ReturnType<typeof storyPlayTrustedContext>,
  ) => Promise<T>,
): Promise<T> {
  const result = await financeTransaction(h.db, async (tx, fin) => {
    const context = storyPlayTrustedContext(liveWriterAuthority(deps), fin);
    return body(tx, fin, context);
  });
  assert.equal(
    result.status,
    'committed',
    JSON.stringify({ result, errors: h.errors }),
  );
  return result.value;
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
    livePermissionId: string | null;
    purpose: string;
  }>(
    `select live_permission_id as "livePermissionId", purpose::text as purpose
       from usage_operation order by created_at desc limit 1`,
  );
  assert.equal(op?.livePermissionId, null);
  assert.equal(op?.purpose, 'initialization');
  const attempts = await h.rows<{ n: number }>(
    `select count(*)::int as n from usage_attempt`,
  );
  assert.equal(attempts[0]?.n, 0);
  if (admitted.status === 'admitted' && admitted.attemptId) {
    await closeAttemptOperation(asHarness(h), admitted.attemptId);
  }
});

test('exact launch replay returns the same story without a second root operation', async () => {
  const who = await h.player('1000000');
  const q = await h.quote(who);
  const first = await h.launch(who, q, {}, { openingPolicy: 'continue' });
  assert.equal(first.status, 'admitted');
  const second = await h.launch(who, q, {}, { openingPolicy: 'continue' });
  assert.equal(second.status, 'replayed');
  if (first.status !== 'admitted') {
    return;
  }
  assert.equal(second.storyId, first.storyId);
  const ops = await h.rows<{ n: number }>(
    `select count(*)::int as n from usage_operation where story_id = $1`,
    [first.storyId],
  );
  assert.equal(ops[0]?.n, 1);
  if (first.attemptId) {
    await closeAttemptOperation(asHarness(h), first.attemptId);
  }
});

test('T1/T2 provider-free dispatch reserves, authorizes once, and leaves custody unresolved without finality', async () => {
  const who = await h.player('1000000');
  const q = await h.quote(who);
  const deps = h.liveDeps();
  const admitted = await h.launch(who, q, deps, { openingPolicy: 'continue' });
  assert.equal(admitted.status, 'admitted');
  assert.ok(admitted.attemptId);
  const op = await operationOf(asHarness(h), admitted.attemptId!);
  const execution = {
    executionInvocationId: op.execution_binding.executionInvocationId,
    method: 'POST' as const,
    endpoint: LIVE_ROUTE.endpoint,
    headerDigest: sha('live-headers'),
    bytesDigest: sha(admitted.attemptId!),
  };
  const withinCap = '2';
  const quote: Quote = {
    version: 1,
    currency: 'USD',
    priceDigest: op.price_digest,
    routeId: op.route_id,
    routeVersion: op.route_version,
    issuer: LIVE_ROUTE.issuer,
    billingNamespace: LIVE_ROUTE.billingNamespace,
    boundMicrousd: withinCap,
    expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
    nativeUnitMaxima: [],
    wireDigest: execution.bytesDigest,
    executionBinding: execution,
  };
  const binding: AttemptBinding = {
    taskNamespace: op.task_namespace,
    taskId: op.task_id,
    operationId: op.id,
    logicalAttemptId: 'logical-1',
    physicalDispatchKey: `phys-${admitted.attemptId}`,
    execution,
    routeId: op.route_id,
    routeVersion: op.route_version,
    priceDigest: op.price_digest,
    issuer: LIVE_ROUTE.issuer,
    billingNamespace: LIVE_ROUTE.billingNamespace,
    quoteDigest: canonicalDigest(quote),
    deadline: new Date(Date.now() + 10 * 60_000).toISOString(),
  };
  const oversized: Quote = { ...quote, boundMicrousd: '600000' };
  const oversizedBinding: AttemptBinding = {
    ...binding,
    physicalDispatchKey: `phys-oversize-${admitted.attemptId}`,
    quoteDigest: canonicalDigest(oversized),
  };

  const run = { ...RUN, runId: randomUUID() };
  const bound = await financeCommitted(deps, async (tx, fin) =>
    bindRun(tx, fin, op.id, run),
  );
  assert.equal(bound.status, 'bound', JSON.stringify(bound));

  const tooLarge = await financeCommitted(deps, async (tx, fin, context) =>
    reserveAttempt(tx, fin, context, run, op.id, oversizedBinding, oversized),
  );
  assert.deepEqual(tooLarge, { status: 'denied', reason: 'cap_exceeded' });

  const usageAttemptId = await financeCommitted(
    deps,
    async (tx, fin, context) => {
      const reserved = await reserveAttempt(
        tx,
        fin,
        context,
        run,
        op.id,
        binding,
        quote,
      );
      assert.ok(reserved.status === 'reserved', JSON.stringify(reserved));
      const authorized = await authorizeDispatch(
        tx,
        fin,
        context,
        run,
        reserved.attemptId,
        binding,
        binding.deadline,
      );
      assert.equal(
        authorized.status,
        'dispatchCommitted',
        JSON.stringify(authorized),
      );
      return reserved.attemptId;
    },
  );

  const duplicate = await financeTransaction(h.db, async (tx, fin) =>
    authorizeDispatch(
      tx,
      fin,
      storyPlayTrustedContext(liveWriterAuthority(deps), fin),
      run,
      usageAttemptId,
      binding,
      binding.deadline,
    ),
  );
  assert.equal(duplicate.status, 'committed');
  assert.deepEqual(duplicate.value, {
    status: 'denied',
    reason: 'not_reserved',
  });

  const [attempt] = await h.rows<{
    state: string;
    finalObservationId: string | null;
    actualUsd: string | null;
    reservedMicrousd: string;
  }>(
    `select state,
            final_observation_id as "finalObservationId",
            actual_usd::text as "actualUsd",
            reserved_microusd::text as "reservedMicrousd"
       from usage_attempt where id = $1`,
    [usageAttemptId],
  );
  assert.equal(attempt!.state, 'dispatch_committed');
  assert.equal(attempt!.finalObservationId, null);
  assert.equal(attempt!.actualUsd, null);
  assert.equal(attempt!.reservedMicrousd, withinCap);
  const dispatchCount = await h.rows<{ n: number }>(
    `select count(*)::int as n from usage_attempt where operation_id = $1`,
    [op.id],
  );
  assert.equal(dispatchCount[0]?.n, 1);
  await closeAttemptOperation(asHarness(h), admitted.attemptId!);
});
