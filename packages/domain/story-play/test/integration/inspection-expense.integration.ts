// W6-10 T03c: the selected-attempt expense read through the real launch, reserve, release and
// settle transactions, as the composition role. Requires DB_TEST_ADMIN_URL (disposable
// PostgreSQL only); serial. Not run by its author.
// Flat file name on purpose: `test:integration` does not look into subfolders.
// Scope: foreign/undesignated/revoked refusal, no attempt, null operation, a failed retry with
// its own operation only, mismatched association, an operation of another actor, audit refusal.
// Not here: 50+ row paging (the harness route admits 4 dispatches; Usage's expense-read
// integration owns it), a Story Play step without a Usage row (no such row is read).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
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
  createHarness,
  type Harness,
  type Player,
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
async function ready(): Promise<Ready> {
  const player = await h.player();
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
  const { attemptId, operationId } = row!;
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
      stepId: 'step-1',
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
  const result = await reserveStep(h.db, h.deps(), {
    ...r.input,
    try: tryNumber,
  });
  assert.ok(
    result.status === 'committed' && result.value.kind === 'reserved',
    `${JSON.stringify(result)} ${h.errors.join()}`,
  );
  return result.value;
}

async function settle(r: Ready, tryNumber: number) {
  const reserved = await reserve(r, tryNumber);
  const authorized = await authorizeStep(h.db, h.deps(), {
    ...r.input,
    try: tryNumber,
    binding: reserved.binding,
    signal: new AbortController().signal,
  });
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
      amountLexeme: '0.000001',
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

const read = (r: Ready, over: { after?: string; actor?: Player } = {}) =>
  readAttemptExpense(
    h.db,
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
  const r = await ready();
  await settle(r, 1);
  const result = await read(r);
  assert.ok(result.kind === 'ok' && result.page.state === 'available');
  const [truth] = await h.rows<{ actual: string; n: number }>(
    `select sum(actual_usd)::text as actual, count(*)::int as n
       from usage_attempt where operation_id = $1`,
    [r.operationId],
  );
  assert.equal(Number(result.page.bookedUsd), Number(truth!.actual));
  assert.equal(result.page.rows.length, truth!.n);
  assert.ok(result.page.rows[0]?.step);
  assert.equal(result.page.rows[0]?.final?.inputTokens, 100);
  assert.equal(result.page.nextCursor, null);
  assert.doesNotMatch(JSON.stringify(result.page), new RegExp(r.operationId));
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

test('a failed retry lists its own two dispatches and no other operation', async () => {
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
