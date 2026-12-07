// W6-06 G02: commands (decision, opening start, opening advance, retry), retry offers and
// lock order. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
// Direct SQL only for states no operation produces yet: attempt `held`/`failed_known`, a
// revoked or second participant, and an aged initialization attempt.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import {
  authorizeDispatch,
  bindRun,
  closeOperation,
  financeTransaction,
  observeAttempt,
  reserveAttempt,
  type AttemptBinding,
  type FinanceLock,
  type Observation,
  type Quote,
} from '@offscreen/usage/composition';
import type { Tx } from '@offscreen/document-collections';
import {
  admitDecision,
  type CommandDeps,
} from '../../src/admission/decision.js';
import { openAttemptOperation } from '../../src/admission/launch.js';
import { admitOpeningStart } from '../../src/admission/opening-start.js';
import { admitOpeningInTransaction } from '../../src/admission/opening.js';
import {
  quoteCommand,
  type CommandQuoteRequest,
} from '../../src/admission/quote.js';
import { admitRetry } from '../../src/admission/retry.js';
import {
  readLaunchStatus,
  readOperationStatus,
} from '../../src/admission/status.js';
import { storyPlayTrustedContext } from '../../src/execution/usage-binding.js';
import { writerAdmissionPolicy } from '../../src/execution/writer-policy.js';
import { publishGenerated } from '../../src/publication/generated.js';
import {
  openManaged,
  prepareOf,
  publish,
  sealFoundation,
  sealPassage,
} from '../fixtures/publish.js';
import { addMember, bounded } from '../fixtures/rows.js';
import { REPO_ROOT } from '../fixtures/starter.js';
import {
  createHarness,
  KEYS,
  POLICY,
  ROUTE,
  type Harness,
  type Player,
} from './launch-admission.harness.js';

const { canonicalDigest } = createRequire(__filename)(
  join(REPO_ROOT, 'packages/commerce/usage/dist/src/schemas.js'),
) as { canonicalDigest(value: unknown): string };

let h: Harness;
before(async () => {
  h = await createHarness();
});
beforeEach(() => {
  h.errors.length = 0;
});
after(async () => {
  await h?.close();
});

const refused = (code: string) => ({ status: 'refused', code });
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

async function writesNothing<T>(run: () => Promise<T>): Promise<T> {
  const before = await h.counts();
  const result = await run();
  assert.deepEqual(await h.counts(), before);
  return result;
}

async function added<T>(
  run: () => Promise<T>,
): Promise<{ result: T; delta: Record<string, number> }> {
  const before = await h.counts();
  const result = await run();
  const now = await h.counts();
  const delta = Object.fromEntries(
    Object.entries(now)
      .map(([table, n]) => [table, n - before[table]!] as const)
      .filter(([, n]) => n !== 0),
  );
  return { result, delta };
}

/** What one new command with its own attempt writes. */
const ONE_ADMISSION = {
  story_play_admission: 1,
  story_play_attempt: 1,
  story_play_command: 1,
  usage_operation: 1,
};

async function committed<T>(
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<T> {
  const result = await financeTransaction(h.db, body);
  assert.ok(result.status === 'committed', JSON.stringify(result));
  return result.value;
}

interface Ref {
  readonly player: Player;
  readonly launchId: string;
  readonly storyId: string;
  readonly admissionId: string;
  readonly attemptId: string;
}

async function launched(
  openingPolicy: 'continue' | 'hold' = 'continue',
  player?: Player,
): Promise<Ref> {
  const who = player ?? (await h.player());
  const q = await h.quote(who);
  const result = await h.launch(
    who,
    q,
    { holdPermitted: async () => true },
    { openingPolicy },
  );
  assert.ok(
    result.status === 'admitted',
    `${JSON.stringify(result)} ${h.errors.join()}`,
  );
  const [row] = await h.rows<{ admissionId: string; attemptId: string }>(
    `select admission_id as "admissionId", attempt_id as "attemptId"
       from story_play_command where actor_user_id = $1 and command_key = $2`,
    [who.actor.userId, q.launchId],
  );
  return {
    player: who,
    launchId: q.launchId,
    storyId: result.storyId,
    ...row!,
  };
}

const managed = (ref: Ref) =>
  openManaged(h.fx, ref, { owner: ref.player.actor });

/** A launched story whose foundation is published. */
async function foundation(openingPolicy: 'continue' | 'hold' = 'hold') {
  const ref = await launched(openingPolicy);
  const working = await managed(ref);
  await sealFoundation(working, { 'lore/a.md': 'Alpha lore' });
  const { publicationId } = await publish(h.fx, working);
  return { ...ref, foundationId: publicationId };
}

type Purpose = CommandQuoteRequest['purpose'];
const ADMIT = {
  decision: admitDecision,
  'opening-start': admitOpeningStart,
  retry: admitRetry,
} as const;

const commandDeps = (over: Partial<CommandDeps> = {}): CommandDeps => ({
  ...h.deps(),
  keys: KEYS,
  ...over,
});

/** Quotes now; the returned function sends the command. */
async function quotedCommand(
  who: Player,
  storyId: string,
  purpose: Purpose,
  tuple: Record<string, unknown>,
  ttlSeconds?: number,
) {
  const operationId = randomUUID();
  const quote = await quoteCommand(
    h.db,
    { policy: POLICY, keys: KEYS, ttlSeconds },
    who.actor,
    storyId,
    { purpose, commandKey: operationId, tuple },
  );
  assert.ok('quoteToken' in quote, JSON.stringify(quote));
  const request = {
    storyId,
    operationId,
    quoteToken: quote.quoteToken,
    ...tuple,
  };
  const proof = { keys: KEYS, quoteToken: quote.quoteToken };
  return {
    operationId,
    request,
    expiresAt: quote.expiresAt,
    status: () =>
      readOperationStatus(h.db, who.actor, storyId, operationId, proof),
    send: (over: Partial<CommandDeps> = {}) =>
      ADMIT[purpose](h.db, commandDeps(over), who.actor, request),
  };
}

async function startedOpening(base: Awaited<ReturnType<typeof foundation>>) {
  const sent = await quotedCommand(base.player, base.storyId, 'opening-start', {
    expectedFoundationId: base.foundationId,
  });
  const result = await sent.send();
  assert.ok(
    result.status === 'admitted' && result.attemptId,
    `${JSON.stringify(result)} ${h.errors.join()}`,
  );
  return {
    ...base,
    admissionId: result.admissionId,
    attemptId: result.attemptId,
    operationId: sent.operationId,
  };
}

/** A story whose head is a published passage offering one intention. */
async function passage() {
  const opening = await startedOpening(await foundation());
  const working = await managed(opening);
  await sealPassage(working, 'opening');
  const prepared = await prepareOf(h.fx, working);
  const { publicationId } = await publish(h.fx, working, { prepared });
  return { ...opening, passageId: publicationId, working, prepared };
}

/* ---------- Usage through its own operations ---------- */

const RUN = { namespace: 'test', workflowId: 'wf', runId: 'run-1' };

interface OperationRow {
  id: string;
  task_namespace: string;
  task_id: string;
  execution_binding: { executionInvocationId: string };
  route_id: string;
  route_version: string;
  price_digest: string;
}

async function operationOf(attemptId: string): Promise<OperationRow> {
  const [row] = await h.rows<OperationRow>(
    `select o.id, o.task_namespace, o.task_id, o.execution_binding, o.route_id,
            o.route_version, o.price_digest
       from usage_operation o join story_play_attempt a on a.usage_operation_id = o.id
      where a.id = $1`,
    [attemptId],
  );
  assert.ok(row);
  return row;
}

/** One physical dispatch, committed and not yet observed. */
async function dispatched(attemptId: string) {
  const op = await operationOf(attemptId);
  const execution = {
    executionInvocationId: op.execution_binding.executionInvocationId,
    method: 'POST',
    endpoint: ROUTE.endpoint,
    headerDigest: sha('headers'),
    bytesDigest: sha(attemptId),
  };
  const quote: Quote = {
    version: 1,
    currency: 'USD',
    priceDigest: op.price_digest,
    routeId: op.route_id,
    routeVersion: op.route_version,
    issuer: ROUTE.issuer,
    billingNamespace: ROUTE.billingNamespace,
    boundMicrousd: '2',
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
    physicalDispatchKey: `phys-${attemptId}`,
    execution,
    routeId: op.route_id,
    routeVersion: op.route_version,
    priceDigest: op.price_digest,
    issuer: ROUTE.issuer,
    billingNamespace: ROUTE.billingNamespace,
    quoteDigest: canonicalDigest(quote),
    deadline: new Date(Date.now() + 10 * 60_000).toISOString(),
  };
  const physical = await committed(async (tx, fin) => {
    const context = storyPlayTrustedContext(h.deps(), fin);
    const bound = await bindRun(tx, fin, op.id, RUN);
    assert.equal(bound.status, 'bound');
    const reserved = await reserveAttempt(
      tx,
      fin,
      context,
      RUN,
      op.id,
      binding,
      quote,
    );
    assert.ok(reserved.status === 'reserved', JSON.stringify(reserved));
    const authorized = await authorizeDispatch(
      tx,
      fin,
      context,
      RUN,
      reserved.attemptId,
      binding,
      binding.deadline,
    );
    assert.equal(authorized.status, 'dispatchCommitted');
    return reserved.attemptId;
  });

  /** `null` amount is non-final uncertain evidence; otherwise the final charge in USD. */
  const observe = async (
    tx: Tx,
    fin: FinanceLock,
    amount: string | null,
  ): Promise<void> => {
    const observation: Observation = {
      kind: amount === null ? 'uncertain' : 'final_charge',
      evidence: {
        version: 1,
        operationId: op.id,
        physicalDispatchKey: binding.physicalDispatchKey,
        logicalAttemptId: binding.logicalAttemptId,
        executionInvocationId: execution.executionInvocationId,
        routeId: binding.routeId,
        issuer: binding.issuer,
        billingNamespace: binding.billingNamespace,
        providerEffectId: amount === null ? null : `effect-${attemptId}`,
        amountLexeme: amount,
        final: amount !== null,
        measurements: [],
        evidenceDigest: sha(`${attemptId}|${amount}`),
      },
      actorId: 'guard-1',
      source: 'guard',
      observedAt: new Date().toISOString(),
      requiresHold: false,
      holdLaneRevision: null,
    };
    const result = await observeAttempt(
      tx,
      fin,
      { authenticate: async () => ({ ok: true }) },
      RUN,
      physical,
      {
        operationId: op.id,
        physicalDispatchKey: binding.physicalDispatchKey,
        logicalAttemptId: binding.logicalAttemptId,
        executionInvocationId: execution.executionInvocationId,
        routeId: binding.routeId,
        issuer: binding.issuer,
        billingNamespace: binding.billingNamespace,
      },
      observation,
    );
    assert.notEqual(result.status, 'denied', JSON.stringify(result));
  };
  return { observe };
}

async function closed(attemptId: string): Promise<void> {
  const op = await operationOf(attemptId);
  const result = await committed((tx, fin) =>
    closeOperation(
      tx,
      fin,
      {
        executionInvocationId: op.execution_binding.executionInvocationId,
        expectedBindingDigest: canonicalDigest(op.execution_binding),
      },
      op.id,
      'test close',
    ),
  );
  assert.equal(result.status, 'closed', JSON.stringify(result));
}

const setStatus = (attemptId: string, status: 'held' | 'failed_known') =>
  h.rows('update story_play_attempt set status = $2 where id = $1', [
    attemptId,
    status,
  ]);

const revoke = (storyId: string, userId: string) =>
  h.rows(
    'update story_member set can_play = false where story_id = $1 and user_id = $2',
    [storyId, userId],
  );

const blockOf = async (storyId: string) =>
  (
    await h.rows<{ block: string | null }>(
      `select opening_block as block from story_play_admission
        where story_id = $1 and purpose = 'initialization'`,
      [storyId],
    )
  )[0]!.block;

const advance = (admissionId: string, policy = POLICY) =>
  committed((tx, fin) =>
    admitOpeningInTransaction(
      tx,
      fin,
      { ...h.deps(), policy },
      { initializationAdmissionId: admissionId },
    ),
  );

/* ---------- Commands ---------- */

test('a decision on a stale head or an unoffered option is refused', async () => {
  const s = await passage();
  const decide = (expectedPublicationId: string, optionOrdinal: number) =>
    quotedCommand(s.player, s.storyId, 'decision', {
      expectedPublicationId,
      optionOrdinal,
    });
  const stale = await decide(s.foundationId, 0);
  assert.deepEqual(await writesNothing(stale.send), refused('stale_head'));
  const unoffered = await decide(s.passageId, 1);
  assert.deepEqual(
    await writesNothing(unoffered.send),
    refused('option_not_offered'),
  );

  const chosen = await decide(s.passageId, 0);
  const first = await added(chosen.send);
  assert.equal(first.result.status, 'admitted', h.errors.join());
  assert.deepEqual(first.delta, ONE_ADMISSION);
  const again = await writesNothing(chosen.send);
  assert.deepEqual(again, { ...first.result, status: 'replayed' });
  assert.deepEqual(
    await writesNothing(() =>
      admitDecision(h.db, commandDeps(), s.player.actor, {
        ...chosen.request,
        optionOrdinal: 1,
      }),
    ),
    refused('operation_conflict'),
  );
});

test('an unsent command is proven absent only once its quote has expired', async () => {
  const base = await passage();
  const sent = await quotedCommand(
    base.player,
    base.storyId,
    'decision',
    { expectedPublicationId: base.passageId, optionOrdinal: 0 },
    1,
  );
  assert.deepEqual(await writesNothing(sent.status), {
    status: 'not_available',
  });
  await h.expired(sent.expiresAt);
  assert.deepEqual(await writesNothing(sent.status), {
    status: 'command_not_admitted',
  });
  assert.deepEqual(
    await writesNothing(() => sent.send()),
    refused('quote_expired'),
  );
});

test('an expired status read waits for the command that is still committing', async () => {
  const base = await passage();
  const sent = await quotedCommand(
    base.player,
    base.storyId,
    'decision',
    { expectedPublicationId: base.passageId, optionOrdinal: 0 },
    2,
  );
  const [admitted, answer] = await overlap(
    (hold) =>
      sent.send({
        financeTransaction: holding(async () => {
          await h.expired(sent.expiresAt);
          await hold();
        }),
      }),
    sent.status,
  );
  assert.equal(admitted.status, 'admitted', JSON.stringify(admitted));
  assert.ok(answer.status === 'found', JSON.stringify(answer));
});

test('two decision keys racing for one slot admit once and pay once', async () => {
  const s = await passage();
  const tuple = { expectedPublicationId: s.passageId, optionOrdinal: 0 };
  const a = await quotedCommand(s.player, s.storyId, 'decision', tuple);
  const b = await quotedCommand(s.player, s.storyId, 'decision', tuple);
  const { result, delta } = await added(() =>
    Promise.all([a.send(), b.send()]),
  );
  assert.deepEqual(result.map((r) => r.status).sort(), ['admitted', 'refused']);
  assert.deepEqual(
    result.find((r) => r.status === 'refused'),
    refused('slot_taken'),
  );
  assert.deepEqual(delta, ONE_ADMISSION);
});

test('an opening start needs a hold or a block, and checks funding again', async () => {
  const waiting = await foundation('continue');
  const early = await quotedCommand(
    waiting.player,
    waiting.storyId,
    'opening-start',
    { expectedFoundationId: waiting.foundationId },
  );
  assert.deepEqual(
    await writesNothing(early.send),
    refused('opening_not_held'),
  );

  await h.allowance(waiting.player, '10');
  assert.equal((await advance(waiting.admissionId)).status, 'blocked');
  const block = await blockOf(waiting.storyId);
  assert.equal(block, 'funding_unavailable');
  const unfunded = await quotedCommand(
    waiting.player,
    waiting.storyId,
    'opening-start',
    { expectedFoundationId: waiting.foundationId },
  );
  assert.deepEqual(
    await writesNothing(unfunded.send),
    refused('insufficient_allowance'),
  );
});

test('an opening start of a blocked foundation is admitted and the block stays', async () => {
  const s = await foundation('continue');
  const raised = writerAdmissionPolicy({
    ...ROUTE,
    capMicrousd: { ...ROUTE.capMicrousd, opening: '21' },
  });
  assert.equal((await advance(s.admissionId, raised)).status, 'blocked');
  const { delta } = await added(() => startedOpening(s));
  assert.deepEqual(delta, ONE_ADMISSION);
  assert.equal(await blockOf(s.storyId), 'consent_expired');
});

test('an unaffordable opening commits funding_unavailable and nothing else', async () => {
  const s = await foundation('continue');
  await h.allowance(s.player, '10');
  const { result, delta } = await added(() => advance(s.admissionId));
  assert.deepEqual(result, {
    status: 'blocked',
    storyId: s.storyId,
    block: 'funding_unavailable',
  });
  assert.deepEqual(delta, {});
  assert.equal(await blockOf(s.storyId), 'funding_unavailable');
});

test('the opening advance admits once and then reports it', async () => {
  const s = await foundation('continue');
  const first = await added(() => advance(s.admissionId));
  assert.equal(first.result.status, 'admitted', h.errors.join());
  assert.deepEqual(first.delta, {
    story_play_admission: 1,
    story_play_attempt: 1,
    usage_operation: 1,
  });
  const second = await writesNothing(() => advance(s.admissionId));
  assert.deepEqual(second, { ...first.result, status: 'exists' });
});

const INVALIDATIONS: Record<
  string,
  (s: Awaited<ReturnType<typeof foundation>>) => Promise<typeof POLICY>
> = {
  'a changed price digest': async () =>
    writerAdmissionPolicy({
      ...ROUTE,
      unitPrices: {
        ...ROUTE.unitPrices,
        inputMicrousdPerMillionTokens: '101',
      },
    }),
  'a raised opening cap': async () =>
    writerAdmissionPolicy({
      ...ROUTE,
      capMicrousd: { ...ROUTE.capMicrousd, opening: '21' },
    }),
  'a revoked participant': async (s) => {
    await revoke(s.storyId, s.player.actor.userId);
    return POLICY;
  },
  'a passed initialization deadline': async (s) => {
    await h.rows(
      `update story_play_attempt set started_at = started_at - interval '25 hours' where id = $1`,
      [s.attemptId],
    );
    return POLICY;
  },
};

for (const [name, invalidate] of Object.entries(INVALIDATIONS))
  test(`the opening advance sets consent_expired after ${name}`, async () => {
    const s = await foundation('continue');
    const policy = await invalidate(s);
    const { result, delta } = await added(() => advance(s.admissionId, policy));
    assert.deepEqual(result, {
      status: 'blocked',
      storyId: s.storyId,
      block: 'consent_expired',
    });
    assert.deepEqual(delta, {});
    assert.equal(await blockOf(s.storyId), 'consent_expired');
  });

test('hold and inspection are refused by default and write nothing', async () => {
  const who = await h.player();
  const held = await h.quote(who);
  assert.deepEqual(
    await writesNothing(() =>
      h.launch(who, held, {}, { openingPolicy: 'hold' }),
    ),
    refused('hold_not_permitted'),
  );
  const inspected = await h.quote(who, { inspect: true });
  assert.deepEqual(
    await writesNothing(() => h.launch(who, inspected)),
    refused('inspection_not_permitted'),
  );
});

test('a participant revoked after the quote is refused with no Usage row', async () => {
  const s = await passage();
  const decision = await quotedCommand(s.player, s.storyId, 'decision', {
    expectedPublicationId: s.passageId,
    optionOrdinal: 0,
  });
  await revoke(s.storyId, s.player.actor.userId);
  assert.deepEqual(
    await writesNothing(decision.send),
    refused('not_available'),
  );
  // The trusted context alone, past the composer's own participant check.
  await writesNothing(() =>
    assert.rejects(
      financeTransaction(h.db, (tx, fin) =>
        openAttemptOperation(tx, fin, h.deps(), {
          purpose: 'continuation',
          affordable: ['continuation'],
          attemptId: randomUUID(),
          actorId: s.player.actor.userId,
          accountId: s.player.accountId,
          storyId: s.storyId,
        }),
      ),
      /admission refused: authority_refused/,
    ),
  );
});

/* ---------- Retry and its offer ---------- */

const offeredRetry = async (
  s: { player: Player; storyId: string },
  operationId: string,
) => {
  const status = await readOperationStatus(
    h.db,
    s.player.actor,
    s.storyId,
    operationId,
  );
  assert.ok(status.status === 'found', JSON.stringify(status));
  return status.operation.actions.retry;
};

const retryOf = (who: Player, storyId: string, expectedAttemptId: string) =>
  quotedCommand(who, storyId, 'retry', { expectedAttemptId });

/** The offer is absent and the command refuses, writing nothing. */
async function notRetryable(
  s: Awaited<ReturnType<typeof startedOpening>>,
): Promise<void> {
  assert.equal(await offeredRetry(s, s.operationId), undefined);
  const retry = await retryOf(s.player, s.storyId, s.attemptId);
  assert.deepEqual(
    await writesNothing(retry.send),
    refused('retry_not_eligible'),
  );
}

test('a held predecessor is neither offered nor admitted', async () => {
  const s = await startedOpening(await foundation());
  await closed(s.attemptId);
  await setStatus(s.attemptId, 'held');
  await notRetryable(s);
});

test('a failed attempt with an open or uncertain operation is not retryable', async () => {
  const s = await startedOpening(await foundation());
  await setStatus(s.attemptId, 'failed_known');
  // Open to new effects.
  await notRetryable(s);
  const physical = await dispatched(s.attemptId);
  await committed((tx, fin) => physical.observe(tx, fin, null));
  await closed(s.attemptId);
  await notRetryable(s);
  // The final charge clears it. (An unresolved effect also blocks the whole Usage lane.)
  await committed((tx, fin) => physical.observe(tx, fin, '0.000001'));
  assert.deepEqual(await offeredRetry(s, s.operationId), {
    admissionId: s.admissionId,
    expectedAttemptId: s.attemptId,
  });
  const retry = await retryOf(s.player, s.storyId, s.attemptId);
  assert.equal((await retry.send()).status, 'admitted', h.errors.join());
});

test('a cleared predecessor is offered and admitted, for its actor only', async () => {
  const s = await startedOpening(await foundation());
  const physical = await dispatched(s.attemptId);
  await committed((tx, fin) => physical.observe(tx, fin, '0.000001'));
  await closed(s.attemptId);
  await setStatus(s.attemptId, 'failed_known');

  const other = await h.player();
  await addMember(h.fx, s.storyId, other.actor.userId);
  assert.deepEqual(
    await readOperationStatus(h.db, other.actor, s.storyId, s.operationId),
    { status: 'not_available' },
  );
  const foreign = await retryOf(other, s.storyId, s.attemptId);
  assert.deepEqual(
    await writesNothing(foreign.send),
    refused('retry_not_eligible'),
  );

  assert.deepEqual(await offeredRetry(s, s.operationId), {
    admissionId: s.admissionId,
    expectedAttemptId: s.attemptId,
  });
  const retry = await retryOf(s.player, s.storyId, s.attemptId);
  const { result, delta } = await added(retry.send);
  assert.ok(result.status === 'admitted', h.errors.join());
  assert.equal(result.admissionId, s.admissionId);
  assert.deepEqual(delta, {
    story_play_attempt: 1,
    story_play_command: 1,
    usage_operation: 1,
  });
  const first = await operationOf(s.attemptId);
  const second = await operationOf(result.attemptId!);
  assert.notEqual(second.id, first.id);
  assert.equal(second.task_id, result.attemptId);

  // The offer is gone once the predecessor has a successor, as is the admission of it.
  await notRetryable(s);
  assert.equal(await offeredRetry(s, retry.operationId), undefined);
});

test('the launch status offers the retry of a cleared initialization', async () => {
  const s = await launched();
  const offer = async () => {
    const status = await readLaunchStatus(
      h.db,
      h.deps(),
      s.player.actor,
      s.launchId,
    );
    assert.ok(status.status === 'found', JSON.stringify(status));
    return status.launch.actions.retry;
  };
  await setStatus(s.attemptId, 'failed_known');
  assert.equal(await offer(), undefined);
  await closed(s.attemptId);
  assert.deepEqual(await offer(), {
    admissionId: s.admissionId,
    expectedAttemptId: s.attemptId,
  });
  const retry = await retryOf(s.player, s.storyId, s.attemptId);
  assert.equal((await retry.send()).status, 'admitted', h.errors.join());
  assert.equal(await offer(), undefined);
});

/* ---------- Lock order ---------- */

const signal = () => {
  let fire!: () => void;
  const fired = new Promise<void>((resolve) => (fire = resolve));
  return { fire, fired };
};

/** Resolves once a backend of this database waits for a lock. */
async function someoneWaits(): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    const [row] = await h.rows<{ n: number }>(
      `select count(*)::int as n from pg_locks l join pg_stat_activity a on a.pid = l.pid
        where not l.granted and a.datname = current_database()`,
    );
    if (row!.n > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail('nothing waited for a lock');
}

/**
 * `holder` runs to the end of its body and keeps its locks; `waiter` must block on them,
 * then both finish. A deadlock or lock timeout fails one of them.
 */
async function overlap<A, B>(
  holder: (hold: () => Promise<void>) => Promise<A>,
  waiter: () => Promise<B>,
): Promise<[A, B]> {
  const entered = signal();
  const release = signal();
  const first = holder(async () => {
    entered.fire();
    await release.fired;
  });
  let second: Promise<B> | undefined;
  try {
    await bounded(entered.fired);
    second = waiter();
    second.catch(() => undefined);
    await someoneWaits();
  } finally {
    release.fire();
  }
  return bounded(Promise.all([first, second!]));
}

const holding =
  (hold: () => Promise<void>): typeof financeTransaction =>
  (db, body) =>
    financeTransaction(db, async (tx, fin) => {
      try {
        return await body(tx, fin);
      } finally {
        await hold();
      }
    });

async function sealedOpening() {
  const s = await startedOpening(await foundation());
  const working = await managed(s);
  await sealPassage(working, 'opening');
  const prepared = await prepareOf(h.fx, working);
  const decision = await quotedCommand(s.player, s.storyId, 'decision', {
    expectedPublicationId: s.foundationId,
    optionOrdinal: 0,
  });
  const publishIn = (tx: Tx) =>
    publishGenerated(tx, {
      attemptId: working.attemptId,
      executorRef: working.executorRef,
      prepared,
    });
  return { decision, publishIn };
}

test('a decision waits for an in-flight publication and then sees its head', async () => {
  const { decision, publishIn } = await sealedOpening();
  const [publication, result] = await overlap(
    (hold) =>
      h.db.transaction(async (tx) => {
        const value = await publishIn(tx);
        await hold();
        return value;
      }),
    () => decision.send(),
  );
  assert.equal(publication.replayed, false);
  assert.deepEqual(result, refused('stale_head'));
});

test('a publication waits for a decision that holds the story', async () => {
  const { decision, publishIn } = await sealedOpening();
  const [result, publication] = await overlap(
    (hold) => decision.send({ financeTransaction: holding(hold) }),
    () => h.db.transaction(publishIn),
  );
  assert.deepEqual(result, refused('wrong_head'));
  assert.equal(publication.replayed, false);
});

test('an admitted decision and a publication replay do not deadlock', async () => {
  const s = await passage();
  const decision = await quotedCommand(s.player, s.storyId, 'decision', {
    expectedPublicationId: s.passageId,
    optionOrdinal: 0,
  });
  const [result, replay] = await overlap(
    (hold) => decision.send({ financeTransaction: holding(hold) }),
    () => publish(h.fx, s.working, { prepared: s.prepared }),
  );
  assert.equal(result.status, 'admitted', h.errors.join());
  assert.equal(replay.replayed, true);
});

/*
 * A dispatched, unobserved attempt blocks new operations of its whole lane, so the launch
 * is refused when it goes first and admitted when it follows the settlement.
 */
async function racingSettlement() {
  const earlier = await launched();
  const physical = await dispatched(earlier.attemptId);
  const q = await h.quote(earlier.player);
  return {
    launch: (over = {}) => h.launch(earlier.player, q, over),
    settle: (run: typeof financeTransaction) =>
      run(h.db, (tx, fin) => physical.observe(tx, fin, '0.000001')),
  };
}

test('a settlement waits for a launch that holds the finance lock', async () => {
  const { launch, settle } = await racingSettlement();
  const [result, settlement] = await overlap(
    (hold) => launch({ financeTransaction: holding(hold) }),
    () => settle(financeTransaction),
  );
  assert.deepEqual(result, refused('unresolved_effect'));
  assert.equal(settlement.status, 'committed');
});

test('a launch waits for a settlement and is then admitted', async () => {
  const { launch, settle } = await racingSettlement();
  const [settlement, result] = await overlap(
    (hold) => settle(holding(hold)),
    () => launch(),
  );
  assert.equal(settlement.status, 'committed');
  assert.equal(result.status, 'admitted', h.errors.join());
});
