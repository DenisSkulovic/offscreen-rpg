// W6-07 T02: step custody (src/steps) against the real Usage cores, as the composition
// role. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial. Direct SQL only
// to read rows back and to mirror grants.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import {
  bindExecution,
  financeTransaction,
} from '@offscreen/usage/composition';
import type { StepRequest } from '@offscreen/models/execution';
import { AuthorityDenied } from '@offscreen/stories';
import { eraseContent } from '../../../src/legacy/content/erase.js';
import {
  executorRefOf,
  type RunRef,
} from '../../../src/legacy/writing/attempts/bind.js';
import {
  authorizeStep,
  consumePermit,
} from '../../../src/legacy/writing/steps/authorize.js';
import { captureBodies } from '../../../src/legacy/writing/steps/capture.js';
import { recoverStep } from '../../../src/legacy/writing/steps/recover.js';
import { releaseUnsentStep } from '../../../src/legacy/writing/steps/release.js';
import {
  prepareStableWire,
  reserveStep,
  type ReservedStep,
  type ReserveStepInput,
} from '../../../src/legacy/writing/steps/reserve.js';
import {
  recordEffectId,
  settleStep,
  storeResult,
  type SettleStepInput,
} from '../../../src/legacy/writing/steps/settle.js';
import { headRow, queryRows, recordExecutor } from '../../fixtures/rows.js';
import {
  createHarness,
  scriptedWriterAuthority,
  type Harness,
  type Player,
} from './launch-admission.harness.js';

let h: Harness;
before(async () => {
  h = await createHarness();
  // story_play_step: exactly what game_runtime holds.
  const admin = await h.superuser();
  try {
    const grants = await queryRows<{ grant: string }>(
      admin,
      `select format('grant %s on table public.%I to usage_composition_runtime',
                     privilege_type, table_name) as "grant"
         from information_schema.role_table_grants
        where grantee = 'game_runtime' and table_schema = 'public'
          and table_name = 'story_play_step'`,
    );
    assert.ok(grants.length > 0);
    for (const row of grants) {
      await admin.query(row.grant);
    }
  } finally {
    await admin.end();
  }
});
beforeEach(() => {
  h.errors.length = 0;
});
after(async () => {
  await h.close();
});

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const live = () => new AbortController().signal;

interface Ready {
  readonly player: Player;
  readonly storyId: string;
  readonly attemptId: string;
  readonly operationId: string;
  readonly run: RunRef;
  readonly input: ReserveStepInput;
}

async function launch(player: Player) {
  const quoted = await h.quote(player);
  const result = await h.launch(player, quoted);
  assert.ok(
    result.status === 'admitted',
    `${JSON.stringify(result)} ${h.errors.join()}`,
  );
  return { quoted, storyId: result.storyId };
}

const wireBytes = (attemptId: string) =>
  Buffer.from(`wire ${attemptId}`.padEnd(10_000, '.'));

/** A launched story whose running attempt has an executor and a bound Run. */
async function ready(deadlineMs = 10 * 60_000): Promise<Ready> {
  const player = await h.player();
  const { quoted, storyId } = await launch(player);
  const row = headRow(
    await h.rows<{ attemptId: string; operationId: string }>(
      `select a.id as "attemptId", a.usage_operation_id as "operationId"
       from story_play_command c join story_play_attempt a on a.id = c.attempt_id
      where c.actor_user_id = $1 and c.command_key = $2`,
      [player.actor.userId, quoted.launchId],
    ),
    'launch attempt row',
  );
  const { attemptId, operationId } = row;
  const run: RunRef = {
    namespace: 'ns',
    workflowId: `wf-${attemptId}`,
    runId: randomUUID(),
  };
  // Story Play and Usage hold the same executor (`bindAttempt` binds both).
  const executorRef = executorRefOf(run);
  const bound = await financeTransaction(h.db, (tx, fin) =>
    bindExecution(tx, fin, { operationId, execution: executorRef }),
  );
  assert.deepEqual(bound, { status: 'committed', value: { status: 'bound' } });
  await recordExecutor(h.fx, attemptId, executorRef);
  const captured = headRow(
    await captureBodies(
      h.db,
      { storyId, attemptId, userId: player.actor.userId, executorRef },
      [{ text: `instructions ${attemptId}`, mediaType: 'text/plain' }],
    ),
    'instruction body',
  );
  const bytes = wireBytes(attemptId);
  return {
    player,
    storyId,
    attemptId,
    operationId,
    run,
    input: {
      storyId,
      userId: player.actor.userId,
      attemptId,
      executorRef,
      run,
      stepId: 'step-1',
      try: 1,
      turnId: 'turn-1',
      inputDigests: [captured.digest],
      // 10 000 input tokens at 100 and 10 000 output at 400 per million: 5 micro-USD.
      wire: { sha256: sha(bytes.toString()), size: bytes.length },
      maxOutputTokens: 10_000,
      deadline: new Date(Date.now() + deadlineMs).toISOString(),
    },
  };
}

type Reserved = Extract<ReservedStep, { kind: 'reserved' }>;

async function reserve(r: Ready, tryNumber = 1): Promise<Reserved> {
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

const authorize = (r: Ready, reserved: Reserved, tryNumber = 1) =>
  authorizeStep(
    h.db,
    {},
    {
      ...r.input,
      try: tryNumber,
      binding: reserved.binding,
      signal: live(),
    },
  );

const release = (r: Ready, tryNumber = 1) =>
  releaseUnsentStep(h.db, { ...r.input, try: tryNumber });

const recover = (r: Ready) => recoverStep(h.db, r.input);

const money = (r: Ready) =>
  h.rows<{
    state: string;
    reserved: string;
    actual: string | null;
    effect: string | null;
  }>(
    `select state, amount_microusd::text as reserved, cost_usd::text as actual,
            effect_id as effect
       from usage_attempt where operation_id = $1 order by created_at, id`,
    [r.operationId],
  );

/** Usage's settlement records: every report about an outcome, in order. */
const settlements = (r: Ready) =>
  h.rows<{ kind: string }>(
    `select s.kind from usage_settlement s join usage_attempt a on a.id = s.attempt_id
      where a.operation_id = $1 order by s.recorded_at, s.id`,
    [r.operationId],
  );

/** The attempt's open flags. */
const flags = (r: Ready) =>
  h.rows<{ kind: string }>(
    `select f.kind from usage_flag f join usage_attempt a on a.id = f.attempt_id
      where a.operation_id = $1 and f.resolved_at is null order by f.kind`,
    [r.operationId],
  );

const usageOf = async (r: Ready) => headRow(await money(r), 'usage attempt');

const stepOf = async (r: Ready) => headRow(await steps(r), 'story play step');

const steps = (r: Ready) =>
  h.rows<{
    try: string;
    ordinal: string;
    status: string;
    reason: string | null;
    usage: string | null;
    key: string | null;
    result: string | null;
    terminal: boolean;
    dispatched: boolean;
  }>(
    `select logical_attempt_id as try, ordinal::text, status, reason,
            usage_attempt_id as usage, physical_dispatch_key as key,
            result_digest as result, terminal_at is not null as terminal,
            dispatched_at is not null as dispatched
       from story_play_step where attempt_id = $1 order by ordinal`,
    [r.attemptId],
  );

const settleInput = (
  r: Ready,
  reserved: Reserved,
  resultDigest: string,
  amountLexeme: string | null,
): SettleStepInput => ({
  ...r.input,
  binding: reserved.binding,
  observedAt: new Date().toISOString(),
  evidence: {
    providerEffectId: `effect-${r.attemptId}`,
    amountLexeme,
    measurements: [
      { state: 'known', name: 'input_tokens', value: '100' },
      { state: 'known', name: 'output_tokens', value: '200' },
    ],
  },
  outcome: { status: 'answer', resultDigest },
  usageSummary: { outputTokens: 200 },
});

const store = (r: Ready, text = `answer ${r.attemptId}`) =>
  storeResult(h.db, r.input, { text, mediaType: 'text/plain' });

async function result(r: Ready, text?: string) {
  const stored = await store(r, text);
  assert.ok(stored, 'an erasure is pending: nothing was stored');
  return stored;
}

/**
 * Erases a body that no step of the attempt uses. It marks every funded attempt of the
 * story while the attempt's own inputs and results stay live.
 */
async function markByErasure(r: Ready): Promise<void> {
  const text = `elsewhere ${randomUUID()}`;
  const other = headRow(
    await captureBodies(h.db, r.input, [{ text, mediaType: 'text/plain' }]),
    'erasure body',
  );
  await eraseContent(h.fx.runtime, r.storyId, other.digest);
  const marked = headRow(
    await h.rows<{ marked: boolean }>(
      `select erasure_pending_at is not null as marked
       from story_play_attempt where id = $1`,
      [r.attemptId],
    ),
    'erasure marker',
  );
  assert.equal(marked.marked, true);
}

const contentClass = async (r: Ready, digest: string) =>
  (
    await h.rows<{ class: string }>(
      `select class from story_play_content where story_id = $1 and digest = $2`,
      [r.storyId, digest],
    )
  ).map((row) => row.class);

/** Each case books the charge of what it dispatched, so nothing stays held. */
async function finish(r: Ready, reserved: Reserved, tryNumber = 1) {
  const stored = await result(r);
  const settled = await settleStep(h.db, {
    ...settleInput(r, reserved, stored.digest, '0.000001'),
    try: tryNumber,
  });
  assert.ok(
    settled.status === 'committed' && settled.value.kind === 'settled',
    `${JSON.stringify(settled)} ${h.errors.join()}`,
  );
}

test('reserve, authorize and settle a known cost; each replay is idempotent', async () => {
  const r = await ready();
  assert.deepEqual(await recover(r), { kind: 'absent' });

  const reserved = await reserve(r);
  assert.equal(reserved.quote.boundMicrousd, '5');
  const again = await reserve(r);
  assert.equal(again.usageAttemptId, reserved.usageAttemptId);
  assert.deepEqual(again.binding, reserved.binding);
  const held = [
    { state: 'reserved', reserved: '5', actual: null, effect: null },
  ];
  assert.deepEqual(await money(r), held);
  assert.equal((await steps(r)).length, 1);
  assert.deepEqual(await recover(r), { kind: 'unsent', try: 1 });

  const authorized = await authorize(r, reserved);
  assert.ok(
    authorized.kind === 'authorized',
    `${JSON.stringify(authorized)} ${h.errors.join()}`,
  );
  assert.equal(authorized.usageAttemptId, reserved.usageAttemptId);
  const consumed = consumePermit(
    authorized.permit,
    live(),
    wireBytes(r.attemptId),
  );
  assert.equal(consumed.status, 'consumed', JSON.stringify(consumed));
  // One send per authorization.
  assert.equal(
    consumePermit(authorized.permit, live(), wireBytes(r.attemptId)).status,
    'denied',
  );
  assert.deepEqual(await authorize(r, reserved), { kind: 'not_reserved' });
  assert.equal((await usageOf(r)).state, 'authorized');
  assert.deepEqual(await recover(r), { kind: 'unknown', try: 1 });
  // A reserve rerun after dispatch reads the stored try.
  const late = await reserveStep(
    h.db,
    scriptedWriterAuthority(h.deps()),
    r.input,
  );
  assert.deepEqual(late, {
    status: 'committed',
    value: { kind: 'ended', status: 'dispatched', reason: null },
  });
  assert.deepEqual(await release(r), {
    status: 'committed',
    value: { kind: 'dispatched' },
  });

  const stored = await result(r);
  const input = settleInput(r, reserved, stored.digest, '0.000003');
  const expected = {
    status: 'committed',
    value: {
      kind: 'settled',
      financialDisposition: 'compatible',
      status: 'answer',
      reason: null,
    },
  };
  assert.deepEqual(await settleStep(h.db, input), expected, h.errors.join());
  const booked = await money(r);
  const seen = await settlements(r);
  assert.equal(booked.length, 1);
  const bookedUsage = headRow(booked, 'booked usage');
  assert.equal(bookedUsage.state, 'settled');
  assert.equal(Number(bookedUsage.actual), 0.000003);
  assert.equal(bookedUsage.effect, `effect-${r.attemptId}`);
  assert.deepEqual(
    seen.map((o) => o.kind),
    ['charged'],
  );
  assert.deepEqual(await settleStep(h.db, input), expected);
  assert.deepEqual(
    await settleStep(h.db, {
      ...input,
      observedAt: new Date(Date.now() + 1000).toISOString(),
    }),
    expected,
  );
  assert.deepEqual(await money(r), booked);
  assert.deepEqual(await settlements(r), seen);

  const row = await stepOf(r);
  assert.equal(row.result, stored.digest);
  assert.ok(row.terminal && row.dispatched);
  assert.deepEqual(await recover(r), {
    kind: 'terminal',
    try: 1,
    status: 'answer',
    reason: null,
    usageSummary: { outputTokens: 200 },
    result: `answer ${r.attemptId}`,
  });
});

test('release of an unsent try returns the money and allows try + 1', async () => {
  const r = await ready();
  const first = await reserve(r);
  // Try 2 is not allowed while try 1 holds money.
  assert.deepEqual(
    await reserveStep(h.db, scriptedWriterAuthority(h.deps()), {
      ...r.input,
      try: 2,
    }),
    {
      status: 'committed',
      value: { kind: 'refused', reason: 'try_not_allowed' },
    },
  );
  const released = { status: 'committed', value: { kind: 'released' } };
  assert.deepEqual(await release(r), released, h.errors.join());
  assert.deepEqual(await release(r), released);
  assert.equal((await usageOf(r)).state, 'released');
  // A release is not a settlement: nothing was sent, so nothing is reported.
  assert.deepEqual(await settlements(r), []);
  assert.deepEqual(await authorize(r, first), { kind: 'not_reserved' });
  assert.deepEqual(await recover(r), {
    kind: 'terminal',
    try: 1,
    status: 'failed',
    reason: 'released_unsent',
    usageSummary: null,
  });
  assert.deepEqual(
    await reserveStep(h.db, scriptedWriterAuthority(h.deps()), r.input),
    {
      status: 'committed',
      value: { kind: 'ended', status: 'failed', reason: 'released_unsent' },
    },
  );

  const second = await reserve(r, 2);
  assert.notEqual(second.usageAttemptId, first.usageAttemptId);
  assert.deepEqual(await recover(r), { kind: 'unsent', try: 2 });
  assert.equal((await authorize(r, second, 2)).kind, 'authorized');
  assert.deepEqual(
    (await money(r)).map((m) => [m.state, m.reserved]),
    [
      ['released', '5'],
      ['authorized', '5'],
    ],
  );
  await finish(r, second, 2);
});

test('release against authorize has exactly one winner', async () => {
  const winners = new Set<string>();
  for (let i = 0; i < 8; i += 1) {
    const r = await ready();
    const reserved = await reserve(r);
    const releaseFirst = i % 2 === 0;
    const a = releaseFirst ? undefined : authorize(r, reserved);
    if (!releaseFirst) {
      await sleep(i);
    }
    const b = release(r);
    if (releaseFirst) {
      await sleep(i);
    }
    const [authorized, released] = await Promise.all([
      a ?? authorize(r, reserved),
      b,
    ]);
    assert.ok(released.status === 'committed', JSON.stringify(released));
    const row = await stepOf(r);
    const usage = await usageOf(r);
    if (released.value.kind === 'released') {
      winners.add('release');
      assert.deepEqual(authorized, { kind: 'not_reserved' });
      assert.deepEqual(
        [row.status, row.reason, usage.state],
        ['failed', 'released_unsent', 'released'],
      );
    } else {
      winners.add('authorize');
      assert.equal(authorized.kind, 'authorized', JSON.stringify(authorized));
      assert.deepEqual([row.status, usage.state], ['dispatched', 'authorized']);
      await finish(r, reserved);
    }
  }
  assert.deepEqual([...winners].sort(), ['authorize', 'release']);
});

test('concurrent identical reserves and settles never double-reserve or double-book', async () => {
  const r = await ready();
  const [a, b] = await Promise.all([reserve(r), reserve(r)]);
  assert.equal(a.usageAttemptId, b.usageAttemptId);
  assert.equal((await money(r)).length, 1);
  assert.equal((await steps(r)).length, 1);
  const both = await Promise.all([authorize(r, a), authorize(r, a)]);
  assert.deepEqual(both.map((x) => x.kind).sort(), [
    'authorized',
    'not_reserved',
  ]);
  const stored = await result(r);
  const input = settleInput(r, a, stored.digest, '0.000004');
  const settled = await Promise.all([
    settleStep(h.db, input),
    settleStep(h.db, input),
  ]);
  assert.deepEqual(settled[0], settled[1]);
  assert.deepEqual(
    (await settlements(r)).map((o) => o.kind),
    ['charged'],
  );
  assert.equal(Number((await usageOf(r)).actual), 0.000004);
});

test('an unknown cost keeps the reservation held; the late charge books once', async () => {
  const r = await ready();
  const reserved = await reserve(r);
  assert.equal((await authorize(r, reserved)).kind, 'authorized');
  const effect = {
    ...r.input,
    binding: reserved.binding,
    observedAt: new Date().toISOString(),
    providerEffectId: `effect-${r.attemptId}`,
  };
  const noted = {
    status: 'committed',
    value: {
      kind: 'settled',
      financialDisposition: 'unresolved',
      status: 'dispatched',
      reason: null,
    },
  };
  assert.deepEqual(await recordEffectId(h.db, effect), noted, h.errors.join());
  assert.deepEqual(await recordEffectId(h.db, effect), noted);

  const stored = await result(r);
  const unknown = settleInput(r, reserved, stored.digest, null);
  const unresolved = {
    status: 'committed',
    value: {
      kind: 'settled',
      financialDisposition: 'unresolved',
      status: 'unknown',
      reason: 'financial-settlement-unresolved',
    },
  };
  assert.deepEqual(await settleStep(h.db, unknown), unresolved);
  assert.deepEqual(await settleStep(h.db, unknown), unresolved);
  // Unknown is never zero: the whole reservation stays held under the reported identity.
  assert.deepEqual(await money(r), [
    {
      state: 'authorized',
      reserved: '5',
      actual: null,
      effect: `effect-${r.attemptId}`,
    },
  ]);
  assert.deepEqual(await flags(r), [{ kind: 'unknown_outcome' }]);
  assert.deepEqual(
    (await settlements(r)).map((o) => o.kind),
    ['unknown', 'unknown', 'unknown', 'unknown'],
  );
  // The answer is not promoted while the charge is unknown.
  assert.equal((await recover(r)).kind, 'unknown');

  const charged = settleInput(r, reserved, stored.digest, '0.000002');
  await settleStep(h.db, charged);
  await settleStep(h.db, charged);
  const usage = await usageOf(r);
  assert.equal(usage.state, 'settled');
  assert.equal(Number(usage.actual), 0.000002);
  assert.deepEqual(await flags(r), []);
  assert.equal((await recover(r)).kind, 'unknown');
});

test('settle before dispatch writes nothing; a foreign executor writes nothing', async () => {
  const r = await ready();
  const reserved = await reserve(r);
  const stored = await result(r);
  const input = settleInput(r, reserved, stored.digest, '0.000003');
  assert.deepEqual(await settleStep(h.db, input), {
    status: 'committed',
    value: { kind: 'refused', reason: 'not_dispatched' },
  });
  const foreign = executorRefOf({ ...r.run, runId: randomUUID() });
  await assert.rejects(
    releaseUnsentStep(h.db, { ...r.input, executorRef: foreign }),
    AuthorityDenied,
  );
  assert.equal((await usageOf(r)).state, 'reserved');
  assert.equal((await authorize(r, reserved)).kind, 'authorized');
  await assert.rejects(
    settleStep(h.db, { ...input, executorRef: foreign }),
    AuthorityDenied,
  );
  assert.deepEqual(await settlements(r), []);
  await finish(r, reserved);
});

test('an authorize refused after the deadline releases the reservation in the same commit', async () => {
  const r = await ready(1500);
  const reserved = await reserve(r);
  await sleep(1700);
  const refused = await authorize(r, reserved);
  assert.equal(
    refused.kind,
    'refused',
    `${JSON.stringify(refused)} ${h.errors.join()}`,
  );
  assert.equal((await usageOf(r)).state, 'released');
  const row = await stepOf(r);
  assert.equal(row.status, 'failed');
  assert.equal(refused.kind, 'refused');
  assert.equal(row.reason, refused.reason);
});

test('a wire-unstable try satisfies the table constraints and replays', async () => {
  const r = await ready();
  let n = 0;
  const invoker = {
    prepareWire: () => {
      const bytes = Buffer.from(`body ${String((n += 1))}`);
      return Promise.resolve({
        bytes,
        sha256: sha(bytes.toString()),
        size: bytes.length,
      });
    },
  };
  const step = {
    ...r.input,
    inputManifest: { inputDigests: r.input.inputDigests },
  };
  const expected = {
    kind: 'unstable',
    recorded: {
      status: 'committed',
      value: { status: 'failed', reason: 'wire-unstable' },
    },
  };
  const request: StepRequest = {
    instructions: '',
    messages: [],
    toolChoice: 'none',
    maxOutputTokens: 1,
    abortSignal: new AbortController().signal,
  };
  const check = () => prepareStableWire(h.db, invoker, request, step);
  assert.deepEqual(await check(), expected, h.errors.join());
  assert.deepEqual(await check(), expected);
  const stepRows = await steps(r);
  assert.equal(stepRows.length, 1);
  const unstable = headRow(stepRows, 'unstable step');
  assert.deepEqual(
    [unstable.usage, unstable.key, unstable.result, unstable.terminal],
    [null, null, null, true],
  );
  assert.deepEqual(await money(r), []);
  assert.deepEqual(await recover(r), {
    kind: 'terminal',
    try: 1,
    status: 'failed',
    reason: 'wire-unstable',
    usageSummary: null,
  });
  assert.deepEqual(
    await reserveStep(h.db, scriptedWriterAuthority(h.deps()), r.input),
    {
      status: 'committed',
      value: { kind: 'ended', status: 'failed', reason: 'wire-unstable' },
    },
  );
  // The next ordinal is the next integer: the replay consumed none.
  await reserveStep(h.db, scriptedWriterAuthority(h.deps()), {
    ...r.input,
    stepId: 'step-2',
  });
  const after = await steps(r);
  const first = headRow(after, 'first step');
  const second = after[1];
  assert.ok(second, 'second step');
  assert.equal(BigInt(second.ordinal), BigInt(first.ordinal) + 1n);
});

test('T1, T2 and settle against concurrent launches of the same payer do not deadlock', async () => {
  // Launches of the same payer contend for its lock; no outcome hangs or deadlocks.
  const launching = async (player: Player) => {
    const quoted = await h.quote(player).catch(() => undefined);
    if (quoted === undefined) {
      return 'unquoted';
    }
    const launched = await h.launch(player, quoted);
    return launched.status === 'refused' ? launched.code : launched.status;
  };
  const outcomes: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const r = await ready();
    const quoted = await h.quote(r.player);
    const [reserved, first] = await Promise.all([
      reserve(r),
      h.launch(r.player, quoted),
      recover(r),
      captureBodies(h.db, r.input, [
        { text: `more ${String(i)}`, mediaType: 'text/plain' },
      ]),
    ]);
    outcomes.push(`T1:${first.status}`);
    const [authorized, second] = await Promise.all([
      authorize(r, reserved),
      launching(r.player),
    ]);
    assert.equal(authorized.kind, 'authorized', JSON.stringify(authorized));
    outcomes.push(`T2:${second}`);
    const [, third] = await Promise.all([
      finish(r, reserved),
      launching(r.player),
    ]);
    outcomes.push(`B:${third}`);
  }
  assert.deepEqual(
    h.errors.filter((e) => /deadlock/i.test(e)),
    [],
  );
  console.log(outcomes.join(' '));
});

test('erased inputs: nothing is reserved, or the reservation is released at T2', async () => {
  const early = await ready();
  await eraseContent(
    h.fx.runtime,
    early.storyId,
    headRow(early.input.inputDigests, 'input digest'),
  );
  // The erasure marked the attempt: T1 is denied and writes nothing.
  await assert.rejects(
    reserveStep(h.db, scriptedWriterAuthority(h.deps()), early.input),
    AuthorityDenied,
  );
  assert.deepEqual(await money(early), []);
  assert.deepEqual(await steps(early), []);
  // An unmarked attempt that still names the erased body, as one admitted afterwards can.
  await h.rows(
    'update story_play_attempt set erasure_pending_at = null where id = $1',
    [early.attemptId],
  );
  const refused = await reserveStep(
    h.db,
    scriptedWriterAuthority(h.deps()),
    early.input,
  );
  assert.deepEqual(
    refused,
    {
      status: 'committed',
      value: { kind: 'ended', status: 'failed', reason: 'content-erased' },
    },
    h.errors.join(),
  );
  assert.deepEqual(await money(early), []);
  assert.deepEqual(await recover(early), { kind: 'content-erased', try: 1 });

  const r = await ready();
  const reserved = await reserve(r);
  await eraseContent(
    h.fx.runtime,
    r.storyId,
    headRow(r.input.inputDigests, 'input digest'),
  );
  assert.deepEqual(await authorize(r, reserved), {
    kind: 'refused',
    reason: 'content-erased',
  });
  assert.equal((await usageOf(r)).state, 'released');
});

test('an erased result still books the charge and reads as content-erased', async () => {
  const r = await ready();
  const reserved = await reserve(r);
  assert.equal((await authorize(r, reserved)).kind, 'authorized');
  const stored = await result(r);
  await eraseContent(h.fx.runtime, r.storyId, stored.digest);
  assert.deepEqual(
    await settleStep(h.db, settleInput(r, reserved, stored.digest, '0.000003')),
    {
      status: 'committed',
      value: {
        kind: 'settled',
        financialDisposition: 'compatible',
        status: 'failed',
        reason: 'content-erased',
      },
    },
    h.errors.join(),
  );
  assert.equal((await usageOf(r)).state, 'settled');
  assert.equal((await stepOf(r)).result, null);
  assert.deepEqual(await recover(r), { kind: 'content-erased', try: 1 });
});

test('a marked attempt starts nothing new: no capture, no T1, an unsent try is released', async () => {
  const r = await ready();
  const reserved = await reserve(r);
  await markByErasure(r);
  await assert.rejects(
    captureBodies(h.db, r.input, [{ text: 'late', mediaType: 'text/plain' }]),
    AuthorityDenied,
  );
  await assert.rejects(
    reserveStep(h.db, scriptedWriterAuthority(h.deps()), {
      ...r.input,
      stepId: 'step-2',
    }),
    AuthorityDenied,
  );
  // Every input is still live: the marker alone refuses the dispatch.
  assert.deepEqual(
    await authorize(r, reserved),
    { kind: 'refused', reason: 'content-erased' },
    h.errors.join(),
  );
  assert.deepEqual(
    (await money(r)).map((m) => m.state),
    ['released'],
  );
  assert.deepEqual(await settlements(r), []);
  assert.deepEqual(await authorize(r, reserved), { kind: 'not_reserved' });
  assert.equal((await steps(r)).length, 1);
});

test('marked after dispatch: the answer is not stored, the charge or the unknown stays', async () => {
  const r = await ready();
  const reserved = await reserve(r);
  assert.equal((await authorize(r, reserved)).kind, 'authorized');
  await markByErasure(r);
  assert.equal(await store(r), null);
  assert.deepEqual(await release(r), {
    status: 'committed',
    value: { kind: 'dispatched' },
  });
  const input = (amount: string | null): SettleStepInput => ({
    ...settleInput(r, reserved, '', amount),
    outcome: { status: 'failed', reason: 'content-erased' },
  });
  // Unknown cost: the liability stays and the step is not closed as failed.
  assert.deepEqual(await settleStep(h.db, input(null)), {
    status: 'committed',
    value: {
      kind: 'settled',
      financialDisposition: 'unresolved',
      status: 'unknown',
      reason: 'financial-settlement-unresolved',
    },
  });
  assert.deepEqual(
    (await money(r)).map((m) => [m.state, m.actual]),
    [['authorized', null]],
  );
  assert.equal((await stepOf(r)).result, null);
  // The late authenticated charge books the expense once.
  await settleStep(h.db, input('0.000003'));
  await settleStep(h.db, input('0.000003'));
  const booked = await usageOf(r);
  assert.deepEqual(
    [booked.state, Number(booked.actual)],
    ['settled', 0.000003],
  );
  assert.equal((await money(r)).length, 1, 'no second send');
  assert.equal((await stepOf(r)).result, null);
});

test('marked between storage and settlement: nothing is promoted', async () => {
  const r = await ready();
  const reserved = await reserve(r);
  assert.equal((await authorize(r, reserved)).kind, 'authorized');
  const stored = await result(r);
  await markByErasure(r);
  assert.deepEqual(
    await settleStep(h.db, settleInput(r, reserved, stored.digest, '0.000003')),
    {
      status: 'committed',
      value: {
        kind: 'settled',
        financialDisposition: 'compatible',
        status: 'failed',
        reason: 'content-erased',
      },
    },
    h.errors.join(),
  );
  assert.equal((await usageOf(r)).state, 'settled');
  assert.equal((await stepOf(r)).result, null);
  assert.deepEqual(await contentClass(r, stored.digest), ['optional']);
  assert.deepEqual(await recover(r), { kind: 'content-erased', try: 1 });
});

test('marked after settlement: the row is kept, the body is not read back', async () => {
  const r = await ready();
  const reserved = await reserve(r);
  assert.equal((await authorize(r, reserved)).kind, 'authorized');
  await finish(r, reserved);
  const before = await steps(r);
  await markByErasure(r);
  assert.deepEqual(await recover(r), { kind: 'content-erased', try: 1 });
  assert.deepEqual(await steps(r), before);
});

test('a revoked participant cannot dispatch; the money comes back', async () => {
  const r = await ready();
  const reserved = await reserve(r);
  const admin = await h.superuser();
  try {
    await admin.query(
      'update story_member set can_play = false where story_id = $1',
      [r.storyId],
    );
  } finally {
    await admin.end();
  }
  assert.deepEqual(
    await authorize(r, reserved),
    { kind: 'refused', reason: 'participant_revoked' },
    h.errors.join(),
  );
  assert.equal((await usageOf(r)).state, 'released');
});

// Last in the file: a contradiction leaves the attempt flagged.
test('a contradicting late charge is held and never rewrites the booked one', async () => {
  const r = await ready();
  const reserved = await reserve(r);
  assert.equal((await authorize(r, reserved)).kind, 'authorized');
  const stored = await result(r);
  await settleStep(h.db, settleInput(r, reserved, stored.digest, '0.000002'));
  const conflicting = await settleStep(
    h.db,
    settleInput(r, reserved, stored.digest, '0.000009'),
  );
  assert.equal(
    conflicting.status === 'committed' &&
      conflicting.value.kind === 'settled' &&
      conflicting.value.financialDisposition,
    'held',
  );
  assert.equal(Number((await usageOf(r)).actual), 0.000002);
  assert.deepEqual(await flags(r), [{ kind: 'amount_conflict' }]);
  assert.equal((await money(r)).length, 1, 'no second send');
});
