// W6-10 T03c: the selected-attempt expense read through the real launch, reserve, release and
// settle transactions, as the composition role. Requires DB_TEST_ADMIN_URL (disposable
// PostgreSQL only); serial. Not run by its author.
// Flat file name on purpose: `test:integration` does not look into subfolders.
// Scope: foreign/undesignated/revoked refusal, no attempt, null operation, two physical tries
// of one operation, a real retry attempt with its own operation, exact sub-micro booked text,
// the admitted allowance staying historical, one read as the real game_runtime role,
// mismatched association, an operation of another actor, audit refusal.
// Not here: 50+ row paging (the harness route admits at most 4 dispatches per operation, so
// native paging past one page is not exercised; Usage's expense-read integration owns it), a
// Story Play step without a Usage row (no such row is read).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../fixtures/starter.js';
import { after, before, test } from 'node:test';
import {
  bindRun,
  consumePermit,
  financeTransaction,
  type RunRef,
} from '@offscreen/usage/composition';
import { AuditUnavailable } from '../../src/inspection/audit.js';
import { readAttemptExpense } from '../../src/inspection/attempt-expense.js';
import { inspectionConfigSchema } from '../../src/inspection/config.js';
import { inspectionLaunchDeps } from '../../src/inspection/launch.js';
import { authorizeStep } from '../../src/writing/steps/authorize.js';
import { captureBodies } from '../../src/writing/steps/capture.js';
import { releaseUnsentStep } from '../../src/writing/steps/release.js';
import {
  reserveStep,
  type ReserveStepInput,
} from '../../src/writing/steps/reserve.js';
import { settleStep, storeResult } from '../../src/writing/steps/settle.js';
import { recordExecutor } from '../fixtures/rows.js';
import {
  closeAttemptOperation,
  createHarness,
  quotedCommand,
  type Harness,
  type Player,
  scriptedWriterAuthority,
} from './launch-admission.harness.js';

let h: Harness;
before(async () => {
  h = await createHarness();
  // Mirror the tables game_runtime holds that the read touches (harness only, never production grants).
  const admin = await h.superuser();
  try {
    const { rows } = await admin.query<{ statement: string }>(
      `select format('grant %s on table public.%I to usage_composition_runtime',
                     privilege_type, table_name) as statement
         from information_schema.role_table_grants
        where grantee = 'game_runtime' and table_schema = 'public'
          and table_name in ('story_diagnostic_designation', 'story_diagnostic_access',
                             'story_play_step')`,
    );
    for (const row of rows) {
      await admin.query(row.statement);
    }
  } finally {
    await admin.end();
  }
});
after(async () => {
  await h?.close();
});

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const cfgFor = (player: Player) =>
  inspectionConfigSchema.parse({
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    DEV_INSPECTORS: player.actor.userId,
  });

interface Ready {
  readonly player: Player;
  readonly storyId: string;
  readonly attemptId: string;
  readonly operationId: string;
  readonly input: ReserveStepInput;
}

/** An inspecting player's launched attempt with a bound Run, executor and one body. */
async function ready(who?: Player): Promise<Ready> {
  const player = who ?? (await h.player());
  const quoted = await h.quote(player, { inspect: true });
  const launched = await h.launch(
    player,
    quoted,
    inspectionLaunchDeps(cfgFor(player)),
  );
  assert.ok(
    launched.status === 'admitted',
    `${JSON.stringify(launched)} ${h.errors.join()}`,
  );
  const storyId = launched.storyId;
  const [row] = await h.rows<{ attemptId: string; operationId: string }>(
    `select a.id as "attemptId", a.usage_operation_id as "operationId"
       from story_play_command c join story_play_attempt a on a.id = c.attempt_id
      where c.actor_user_id = $1 and c.command_key = $2`,
    [player.actor.userId, quoted.launchId],
  );
  return bound(player, storyId, row!.attemptId, row!.operationId);
}

/** Binds a Run, an executor and one body to an admitted attempt of an inspecting player's story. */
async function bound(
  player: Player,
  storyId: string,
  attemptId: string,
  operationId: string,
): Promise<Ready> {
  const run: RunRef = {
    namespace: 'ns',
    workflowId: `wf-${attemptId}`,
    runId: randomUUID(),
  };
  await financeTransaction(h.db, (tx, fin) =>
    bindRun(tx, fin, operationId, run),
  );
  const executorRef = `exec-${randomUUID()}`;
  await recordExecutor(h.fx, attemptId, executorRef);
  const [captured] = await captureBodies(
    h.db,
    { storyId, attemptId, userId: player.actor.userId, executorRef },
    [{ text: `instructions ${attemptId}`, mediaType: 'text/plain' }],
  );
  const bytes = Buffer.from(`wire ${attemptId}`.padEnd(10_000, '.'));
  return {
    player,
    storyId,
    attemptId,
    operationId,
    input: {
      storyId,
      userId: player.actor.userId,
      attemptId,
      executorRef,
      run,
      stepId: `step-${attemptId}`,
      try: 1,
      turnId: 'turn-1',
      inputDigests: [captured!.digest],
      wire: { sha256: sha(bytes.toString()), size: bytes.length },
      maxOutputTokens: 10_000,
      deadline: new Date(Date.now() + 600_000).toISOString(),
    },
  };
}

async function reserve(r: Ready, tryNumber: number) {
  const result = await reserveStep(h.db, scriptedWriterAuthority(h.deps()), {
    ...r.input,
    try: tryNumber,
  });
  assert.ok(
    result.status === 'committed' && result.value.kind === 'reserved',
    `${JSON.stringify(result)} ${h.errors.join()}`,
  );
  return result.value;
}

async function settle(r: Ready, tryNumber: number, amount = '0.000001') {
  const reserved = await reserve(r, tryNumber);
  const authorized = await authorizeStep(
    h.db,
    scriptedWriterAuthority(h.deps()),
    {
      ...r.input,
      try: tryNumber,
      binding: reserved.binding,
      signal: new AbortController().signal,
    },
  );
  assert.ok(
    authorized.kind === 'authorized',
    `${JSON.stringify(authorized)} ${h.errors.join()}`,
  );
  const consumed = consumePermit(
    authorized.permit,
    reserved.binding,
    new AbortController().signal,
    Buffer.from(`wire ${r.attemptId}`.padEnd(10_000, '.')),
  );
  assert.equal(consumed.status, 'consumed', JSON.stringify(consumed));
  const stored = await storeResult(h.db, r.input, {
    text: `answer ${r.attemptId}`,
    mediaType: 'text/plain',
  });
  const settled = await settleStep(h.db, {
    ...r.input,
    try: tryNumber,
    binding: reserved.binding,
    observedAt: new Date().toISOString(),
    evidence: {
      providerEffectId: `effect-${r.attemptId}`,
      amountLexeme: amount,
      measurements: [
        { state: 'known', name: 'input_tokens', value: '100' },
        { state: 'known', name: 'output_tokens', value: '200' },
      ],
    },
    outcome: { status: 'answer', resultDigest: stored!.digest },
    usageSummary: { outputTokens: 200 },
  });
  assert.ok(
    settled.status === 'committed' && settled.value.kind === 'settled',
    `${JSON.stringify(settled)} ${h.errors.join()}`,
  );
}

const read = (
  r: Ready,
  over: { after?: string; actor?: Player; db?: Harness['db'] } = {},
) =>
  readAttemptExpense(
    over.db ?? h.db,
    cfgFor(over.actor ?? r.player),
    (over.actor ?? r.player).actor,
    {
      storyId: r.storyId,
      attemptId: r.attemptId,
      after: over.after,
      requestCorrelation: 'req-expense',
    },
  );

test('a settled step reads back the ledger amount, its step and an audit row', async () => {
  const player = await h.player('1000000');
  const r = await ready(player);
  await settle(r, 1);
  const result = await read(r);
  assert.ok(result.kind === 'ok' && result.page.state === 'available');
  const [truth] = await h.rows<{ actual: string; n: number }>(
    `select sum(actual_usd)::text as actual, count(*)::int as n
       from usage_attempt where operation_id = $1`,
    [r.operationId],
  );
  assert.equal(result.page.bookedUsd, truth!.actual);
  assert.equal(result.page.rows.length, truth!.n);
  assert.ok(result.page.rows[0]?.step);
  assert.equal(result.page.rows[0]?.final?.inputTokens, 100);
  assert.equal(result.page.nextCursor, null);
  assert.doesNotMatch(JSON.stringify(result.page), new RegExp(r.operationId));
  // The limit is the policy revision pinned at admission, not the allowance published later.
  const [pinned] = await h.rows<{ rules: { limitMicrousd: string }[] }>(
    `select rules from usage_policy_revision
      where scope_kind = 'account' and scope_key = $1 and revision = 1`,
    [player.accountId],
  );
  assert.deepEqual(result.page.allowance, {
    status: 'limit',
    limitMicrousd: pinned!.rules[0]!.limitMicrousd,
  });
  assert.equal(pinned!.rules[0]!.limitMicrousd, '1000000');
  await h.allowance(player, '2000000');
  const later = await read(r);
  assert.ok(later.kind === 'ok' && later.page.state === 'available');
  assert.deepEqual(later.page.allowance, {
    status: 'limit',
    limitMicrousd: '1000000',
  });
  // One read as the real game_runtime role, with the development-local Usage grants that
  // `dev-actions.sh setup-play` applies (the shipped role contract does not grant them).
  const admin = await h.superuser();
  try {
    const grants = readFileSync(
      join(REPO_ROOT, 'infra/development/usage-custody-grants.sql'),
      'utf8',
    ).replaceAll('__ROLE__', 'game_runtime');
    await admin.query(grants);
  } finally {
    await admin.end();
  }
  const asRuntime = await read(r, { db: h.fx.runtime });
  assert.ok(asRuntime.kind === 'ok' && asRuntime.page.state === 'available');
  assert.equal(asRuntime.page.bookedUsd, truth!.actual);
  const [audit] = await h.rows(
    `select object, action, outcome from story_diagnostic_access
      where story_id = $1 and action = 'attempt-expense'`,
    [r.storyId],
  );
  assert.deepEqual(audit, {
    object: r.attemptId,
    action: 'attempt-expense',
    outcome: 'ok',
  });
});

test('a sub-micro settlement books ceiling micro 1 and the exact decimal text', async () => {
  const r = await ready();
  await settle(r, 1, '0.0000000000001');
  const result = await read(r);
  assert.ok(result.kind === 'ok' && result.page.state === 'available');
  assert.equal(result.page.settledMicrousd, '1');
  const [truth] = await h.rows<{ actual: string }>(
    'select sum(actual_usd)::text as actual from usage_attempt where operation_id = $1',
    [r.operationId],
  );
  assert.equal(result.page.bookedUsd, truth!.actual);
  assert.equal(result.page.rows[0]?.actualUsd, truth!.actual);
});

test('two physical tries of one operation list both dispatches and no other operation', async () => {
  const r = await ready();
  await reserve(r, 1);
  await releaseUnsentStep(h.db, { ...r.input, try: 1 });
  await settle(r, 2);
  const result = await read(r);
  assert.ok(result.kind === 'ok' && result.page.state === 'available');
  assert.deepEqual(
    result.page.rows.map((row) => [row.usageOrdinal, row.state]),
    [
      [1, 'released'],
      [2, 'settled'],
    ],
  );
  assert.ok(result.page.rows.every((row) => row.step !== null));
});

test('a retry attempt reads its own operation with distinct exact totals', async () => {
  const first = await ready();
  await settle(first, 1, '0.000002');
  await closeAttemptOperation(h, first.attemptId);
  await h.rows(
    "update story_play_attempt set status = 'failed_known' where id = $1",
    [first.attemptId],
  );
  const retry = await quotedCommand(h, first.player, first.storyId, 'retry', {
    expectedAttemptId: first.attemptId,
  });
  const admitted = await retry.send();
  assert.ok(
    admitted.status === 'admitted' && admitted.attemptId,
    `${JSON.stringify(admitted)} ${h.errors.join()}`,
  );
  assert.notEqual(admitted.attemptId, first.attemptId);
  const [row] = await h.rows<{ operationId: string }>(
    'select usage_operation_id as "operationId" from story_play_attempt where id = $1',
    [admitted.attemptId],
  );
  const second = await bound(
    first.player,
    first.storyId,
    admitted.attemptId,
    row!.operationId,
  );
  assert.notEqual(second.operationId, first.operationId);
  await settle(second, 1, '0.000005');
  const [one, two] = [await read(first), await read(second)];
  assert.ok(one.kind === 'ok' && one.page.state === 'available');
  assert.ok(two.kind === 'ok' && two.page.state === 'available');
  assert.equal(one.page.bookedUsd, '0.000002');
  assert.equal(two.page.bookedUsd, '0.000005');
  assert.deepEqual([one.page.rows.length, two.page.rows.length], [1, 1]);
  assert.equal(one.page.rows[0]?.step?.stepId, `step-${first.attemptId}`);
  assert.equal(two.page.rows[0]?.step?.stepId, `step-${second.attemptId}`);
});

test('a foreign story, a missing attempt, an undesignated reader and a revoked designation are refused', async () => {
  const r = await ready();
  const other = await ready();
  assert.deepEqual(await read({ ...r, attemptId: other.attemptId }), {
    kind: 'not-found',
  });
  assert.deepEqual(await read({ ...r, attemptId: randomUUID() }), {
    kind: 'not-found',
  });
  assert.deepEqual(await read(r, { actor: other.player }), {
    kind: 'not-found',
  });
  assert.deepEqual(await read(r, { after: 'junk' }), {
    kind: 'invalid-cursor',
  });
  await h.rows('delete from story_diagnostic_designation where story_id = $1', [
    r.storyId,
  ]);
  assert.deepEqual(await read(r), { kind: 'not-found' });
});

test('an attempt without a recorded operation is not recorded, not zero', async () => {
  const r = await ready();
  const admin = await h.superuser();
  try {
    await admin.query(
      'update story_play_attempt set usage_operation_id = null where id = $1',
      [r.attemptId],
    );
  } finally {
    await admin.end();
  }
  const result = await read(r);
  assert.deepEqual(result, {
    kind: 'ok',
    page: {
      state: 'unavailable',
      attemptId: r.attemptId,
      coverage: 'not-recorded',
    },
  });
});

test("another actor's operation is concealed and a mismatched step association is corrupt", async () => {
  const r = await ready();
  const other = await ready();
  await settle(r, 1);
  const admin = await h.superuser();
  try {
    await admin.query("set session_replication_role = 'replica'");
    // The attempt points at an operation of another actor and story (unique per attempt).
    await admin.query(
      'update story_play_attempt set usage_operation_id = null where id = $1',
      [other.attemptId],
    );
    await admin.query(
      'update story_play_attempt set usage_operation_id = $1 where id = $2',
      [other.operationId, r.attemptId],
    );
    assert.deepEqual(await read(r), { kind: 'not-found' });
    await admin.query(
      'update story_play_attempt set usage_operation_id = $1 where id = $2',
      [r.operationId, r.attemptId],
    );
    await admin.query(
      'update story_play_attempt set usage_operation_id = $1 where id = $2',
      [other.operationId, other.attemptId],
    );
    // The step names another dispatch than its Usage row.
    await admin.query(
      `update story_play_step set physical_dispatch_key = 'other' where attempt_id = $1`,
      [r.attemptId],
    );
  } finally {
    await admin.end();
  }
  const result = await read(r);
  assert.equal(result.kind, 'corrupt');
});

test('a read discloses nothing when its audit row cannot be inserted or committed', async () => {
  const r = await ready();
  await settle(r, 1);
  const admin = await h.superuser();
  try {
    await admin.query(
      'revoke insert on story_diagnostic_access from usage_composition_runtime',
    );
    try {
      await assert.rejects(read(r), AuditUnavailable);
    } finally {
      await admin.query(
        'grant insert on story_diagnostic_access to usage_composition_runtime',
      );
    }
    await admin.query(
      `create function public.audit_gate() returns trigger language plpgsql as
         $$ begin raise exception 'audit commit refused'; return null; end $$`,
    );
    await admin.query(
      `create constraint trigger audit_gate after insert on story_diagnostic_access
         deferrable initially deferred for each row execute function public.audit_gate()`,
    );
    try {
      await assert.rejects(read(r));
    } finally {
      await admin.query('drop trigger audit_gate on story_diagnostic_access');
      await admin.query('drop function public.audit_gate()');
    }
  } finally {
    await admin.end();
  }
  const [count] = await h.rows<{ n: number }>(
    `select count(*)::int as n from story_diagnostic_access
      where story_id = $1 and action = 'attempt-expense'`,
    [r.storyId],
  );
  assert.equal(count!.n, 0);
  assert.equal((await read(r)).kind, 'ok');
});
