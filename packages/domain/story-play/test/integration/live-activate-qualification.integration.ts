// LIVE-ACTIVATE-01 integrated provider-free qualification. Requires DB_TEST_ADMIN_URL (disposable PG 18); serial.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { selectionDigest } from '../../src/commands/quotes.js';
import { storyLiveAuthorizationSchema } from '../../src/execution/index.js';
import {
  closeAttemptOperation,
  type Harness,
} from './launch-admission.harness.js';
import {
  createLiveActivateHarness,
  LIVE_POLICY,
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

test('wrong selection digest refuses before consumption', async () => {
  const who = await h.player('1000000');
  const q = await h.quote(who);
  const base = h.liveDeps(who, q);
  const wrong = storyLiveAuthorizationSchema.parse({
    ...base.liveAuthority!.authorization,
    spendingPermission: {
      ...base.liveAuthority!.authorization.spendingPermission!,
      selectionDigest: 'f'.repeat(64),
    },
  });
  const before = await h.counts();
  const result = await h.launch(
    who,
    q,
    h.liveDeps(who, q, {}, wrong),
    { openingPolicy: 'continue' },
  );
  assert.deepEqual(result, refused('live_permission_mismatch'));
  assert.deepEqual(await h.counts(), before);
});

test('short-lived permission refuses generated begin before operation deadline', async () => {
  const who = await h.player('1000000');
  const q = await h.quote(who);
  const base = h.liveDeps(who, q);
  const expired = storyLiveAuthorizationSchema.parse({
    ...base.liveAuthority!.authorization,
    spendingPermission: {
      ...base.liveAuthority!.authorization.spendingPermission!,
      // Ends before the 24 h operation deadline on the admitted attempt.
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    },
  });
  const before = await h.counts();
  const result = await h.launch(
    who,
    q,
    h.liveDeps(who, q, {}, expired),
    { openingPolicy: 'continue' },
  );
  assert.deepEqual(result, refused('authority_refused'));
  assert.deepEqual(await h.counts(), before);
});

test('concurrent root missions cannot both consume one permission', async () => {
  const who = await h.player('1000000');
  const q1 = await h.quote(who);
  const q2 = await h.quote(who);
  const permissionId = randomUUID();
  assert.equal(q1.selection.kind, 'custom');
  const digest1 = selectionDigest(
    q1.selection as Extract<typeof q1.selection, { kind: 'custom' }>,
  );
  const shared = h.liveDeps(who, q1);
  const authorization = storyLiveAuthorizationSchema.parse({
    ...shared.liveAuthority!.authorization,
    spendingPermission: {
      ...shared.liveAuthority!.authorization.spendingPermission!,
      permissionId,
      selectionDigest: digest1,
    },
  });
  const build = (q: typeof q1) => h.liveDeps(who, q, {}, authorization);
  const [a, b] = await Promise.all([
    h.launch(who, q1, build(q1), { openingPolicy: 'continue' }),
    h.launch(who, q2, build(q2), { openingPolicy: 'continue' }),
  ]);
  const admitted = [a, b].filter((r) => r.status === 'admitted');
  const denied = [a, b].filter((r) => r.status === 'refused');
  assert.equal(admitted.length, 1);
  assert.equal(denied.length, 1);
  const ops = await h.rows<{ n: number }>(
    `select count(*)::int as n from usage_operation where live_permission_id = $1`,
    [permissionId],
  );
  assert.equal(ops[0]?.n, 1);
  const winner = admitted[0];
  if (winner?.status === 'admitted' && winner.attemptId) {
    await closeAttemptOperation(asHarness(h), winner.attemptId);
  }
});

test('funded admit persists live permission on usage_operation without usage_attempt rows', async () => {
  const who = await h.player('1000000');
  const q = await h.quote(who);
  const deps = h.liveDeps(who, q);
  const permissionId = deps.liveAuthority!.authorization.spendingPermission!.permissionId;
  const admitted = await h.launch(who, q, deps, { openingPolicy: 'continue' });
  assert.equal(admitted.status, 'admitted');
  const [op] = await h.rows<{ livePermissionId: string | null; purpose: string }>(
    `select live_permission_id as "livePermissionId", purpose::text as purpose
       from usage_operation where live_permission_id = $1`,
    [permissionId],
  );
  assert.ok(op?.livePermissionId);
  assert.equal(op?.purpose, 'initialization');
  const attempts = await h.rows<{ n: number }>(
    `select count(*)::int as n from usage_attempt`,
  );
  assert.equal(attempts[0]?.n, 0);
  assert.equal(LIVE_POLICY.initialization.transport, 'live');
  if (admitted.status === 'admitted' && admitted.attemptId) {
    await closeAttemptOperation(asHarness(h), admitted.attemptId);
  }
});

test('exact launch replay returns the same story without a second root operation', async () => {
  const who = await h.player('1000000');
  const q = await h.quote(who);
  const deps = h.liveDeps(who, q);
  const permissionId = deps.liveAuthority!.authorization.spendingPermission!.permissionId;
  const first = await h.launch(who, q, deps, { openingPolicy: 'continue' });
  assert.equal(first.status, 'admitted');
  const second = await h.launch(who, q, deps, { openingPolicy: 'continue' });
  assert.equal(second.status, 'replayed');
  if (first.status !== 'admitted') return;
  assert.equal(second.storyId, first.storyId);
  const ops = await h.rows<{ n: number }>(
    `select count(*)::int as n from usage_operation where live_permission_id = $1`,
    [permissionId],
  );
  assert.equal(ops[0]?.n, 1);
  if (first.attemptId) {
    await closeAttemptOperation(asHarness(h), first.attemptId);
  }
});