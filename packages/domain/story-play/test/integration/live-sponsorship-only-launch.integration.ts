// Ordinary live gameplay through database-backed payer authority (no env designation).
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import { financeTransaction } from '@offscreen/usage/composition';
import { admitDecision } from '../../src/commands/run-command.js';
import { admitOpeningInTransaction } from '../../src/commands/continue-opening.js';
import {
  openManaged,
  publish,
  sealFoundation,
  sealPassage,
  prepareOf,
} from '../fixtures/publish.js';
import { quoteCommand } from '../../src/commands/quotes.js';
import { addMember } from '../fixtures/rows.js';
import {
  closeAttemptOperation,
  dispatched,
  KEYS,
  launchedRef,
  POLICY,
  quotedCommand,
  type Harness,
} from './launch-admission.harness.js';
import {
  createLiveActivateHarness,
  LIVE_POLICY,
  LIVE_ROUTE,
  type LiveActivateHarness,
} from './live-activate.harness.js';

let h: LiveActivateHarness;

before(async () => {
  h = await createLiveActivateHarness();
});
after(async () => {
  await h?.close();
});

// The live lane runs one operation at a time, so each test closes what it left open.
afterEach(async () => {
  const open = await h.rows<{ id: string }>(
    `select a.id from story_play_attempt a join usage_operation o on o.id = a.usage_operation_id
      where o.closed_to_new_at is null`,
  );
  for (const { id } of open) {
    await closeAttemptOperation(asH(h), id);
  }
});

const asH = (target: LiveActivateHarness) => target as unknown as Harness;

const refused = (code: string) => ({ status: 'refused' as const, code });

test('two enabled payers admit ordinary live launch on the same route without env designation', async () => {
  const first = await h.player('5000000');
  const second = await h.player('5000000');
  for (const who of [first, second]) {
    const q = await h.quote(who);
    const launch = await h.launch(who, q, h.liveDeps(), {
      openingPolicy: 'continue',
    });
    assert.equal(launch.status, 'admitted', JSON.stringify(launch));
    const [initOp] = await h.rows<{ livePermissionId: string | null }>(
      `select live_permission_id as "livePermissionId"
         from usage_operation o
         join story_play_attempt a on a.usage_operation_id = o.id
        where a.id = $1`,
      [launch.attemptId],
    );
    assert.equal(initOp?.livePermissionId, null);
    await closeAttemptOperation(asH(h), launch.attemptId!);
  }
});

test('database-backed live admits launch, opening advance, and continuation without mission permission', async () => {
  const who = await h.player('5000000');
  const q = await h.quote(who);
  const deps = h.liveDeps();
  const launch = await h.launch(who, q, deps, { openingPolicy: 'continue' });
  assert.equal(launch.status, 'admitted', JSON.stringify(launch));
  assert.ok(launch.attemptId);

  const [initOp] = await h.rows<{
    livePermissionId: string | null;
    purpose: string;
  }>(
    `select live_permission_id as "livePermissionId", purpose::text as purpose
       from usage_operation o
       join story_play_attempt a on a.usage_operation_id = o.id
      where a.id = $1`,
    [launch.attemptId],
  );
  assert.equal(initOp?.livePermissionId, null);
  assert.equal(initOp?.purpose, 'initialization');

  await closeAttemptOperation(asH(h), launch.attemptId!);

  const ref = {
    player: who,
    storyId: launch.storyId,
    admissionId: (
      await h.rows<{ admissionId: string }>(
        `select admission_id as "admissionId" from story_play_command
          where actor_user_id = $1 and command_key = $2`,
        [who.actor.userId, q.launchId],
      )
    )[0]!.admissionId,
    attemptId: launch.attemptId!,
    launchId: q.launchId,
  };
  const working = await openManaged(h.fx, ref, { owner: who.actor });
  await sealFoundation(working, { 'lore/a.md': 'Alpha lore' });
  await publish(h.fx, working);

  const opening = await financeTransaction(h.db, async (tx, fin) =>
    admitOpeningInTransaction(tx, fin, deps, {
      initializationAdmissionId: ref.admissionId,
    }),
  );
  assert.equal(opening.status, 'committed');
  if (opening.status !== 'committed') {
    throw new Error('expected commit');
  }
  assert.equal(opening.value.status, 'admitted');
  assert.ok(opening.value.attemptId);

  const [openingOp] = await h.rows<{ livePermissionId: string | null }>(
    `select live_permission_id as "livePermissionId"
       from usage_operation o
       join story_play_attempt a on a.usage_operation_id = o.id
      where a.id = $1`,
    [opening.value.attemptId],
  );
  assert.equal(openingOp?.livePermissionId, null);

  const openingWorking = await openManaged(
    h.fx,
    { ...ref, attemptId: opening.value.attemptId },
    { owner: who.actor },
  );
  await sealPassage(openingWorking, 'opening');
  const prepared = await prepareOf(h.fx, openingWorking);
  const { publicationId: passageId } = await publish(h.fx, openingWorking, {
    prepared,
  });
  await closeAttemptOperation(asH(h), opening.value.attemptId!);

  const decisionOperationId = randomUUID();
  const quoted = await quoteCommand(
    h.db,
    { authority: deps.authority, storyRuntime: deps.storyRuntime, keys: KEYS },
    who.actor,
    ref.storyId,
    {
      purpose: 'decision',
      commandKey: decisionOperationId,
      tuple: { expectedPublicationId: passageId, optionOrdinal: 0 },
    },
  );
  assert.ok('quoteToken' in quoted, JSON.stringify(quoted));
  const decision = await admitDecision(h.db, deps, who.actor, {
    storyId: ref.storyId,
    operationId: decisionOperationId,
    quoteToken: quoted.quoteToken,
    expectedPublicationId: passageId,
    optionOrdinal: 0,
  });
  assert.equal(decision.status, 'admitted', JSON.stringify(decision));
  assert.ok(decision.attemptId);
  await closeAttemptOperation(asH(h), decision.attemptId);

  const [contOp] = await h.rows<{
    livePermissionId: string | null;
    purpose: string;
  }>(
    `select live_permission_id as "livePermissionId", purpose::text as purpose
       from usage_operation order by created_at desc limit 1`,
  );
  assert.equal(contOp?.livePermissionId, null);
  assert.equal(contOp?.purpose, 'continuation');
});

test('ordinary live launch refuses without allowance', async () => {
  const who = await h.player('0');
  const q = await h.quote(who);
  const before = await h.counts();
  const result = await h.launch(who, q, h.liveDeps(), {
    openingPolicy: 'continue',
  });
  assert.deepEqual(result, refused('insufficient_allowance'));
  assert.deepEqual(await h.counts(), before);
});

test('opening advance does not advance an initialization funded under a retired mission permission', async () => {
  const who = await h.player('5000000');
  const q = await h.quote(who);
  const launch = await h.launch(who, q, {}, { openingPolicy: 'continue' });
  assert.equal(launch.status, 'admitted');
  await h.markMissionBound(launch.attemptId!);
  await closeAttemptOperation(asH(h), launch.attemptId!);

  const admissionId = (
    await h.rows<{ admissionId: string }>(
      `select admission_id as "admissionId" from story_play_command
        where actor_user_id = $1 and command_key = $2`,
      [who.actor.userId, q.launchId],
    )
  )[0]!.admissionId;

  const ref = {
    player: who,
    storyId: launch.storyId,
    admissionId,
    attemptId: launch.attemptId!,
    launchId: q.launchId,
  };
  const working = await openManaged(h.fx, ref, { owner: who.actor });
  await sealFoundation(working, { 'lore/a.md': 'Alpha lore' });
  await publish(h.fx, working);

  const opening = await financeTransaction(h.db, async (tx, fin) =>
    admitOpeningInTransaction(tx, fin, h.liveDeps(), {
      initializationAdmissionId: admissionId,
    }),
  );
  assert.equal(opening.status, 'committed');
  if (opening.status !== 'committed') {
    throw new Error('expected commit');
  }
  assert.deepEqual(opening.value, {
    status: 'blocked',
    storyId: launch.storyId,
    block: 'funding_unavailable',
  });
});

/* ---------- Explicit commands on a live story ---------- */

/**
 * A live story whose foundation is published and whose initialization is closed. A live
 * launch always continues, so the opening is explicit only after a block.
 */
async function foundation(allowance = '5000000') {
  const player = await h.player(allowance);
  const ref = await launchedRef(asH(h), 'continue', player);
  await closeAttemptOperation(asH(h), ref.attemptId);
  const working = await openManaged(h.fx, ref, { owner: player.actor });
  await sealFoundation(working, { 'lore/a.md': 'Alpha lore' });
  const { publicationId } = await publish(h.fx, working);
  return { ...ref, foundationId: publicationId };
}

const command = (
  s: { player: Parameters<typeof quotedCommand>[1]; storyId: string },
  purpose: Parameters<typeof quotedCommand>[3],
  tuple: Record<string, unknown>,
) => quotedCommand(asH(h), s.player, s.storyId, purpose, tuple);

async function writesNothing<T>(run: () => Promise<T>): Promise<T> {
  const before = await h.counts();
  const result = await run();
  assert.deepEqual(await h.counts(), before);
  return result;
}

const startOpening = async (s: Awaited<ReturnType<typeof foundation>>) => {
  const sent = await command(s, 'opening-start', {
    expectedFoundationId: s.foundationId,
  });
  const result = await sent.send();
  assert.ok(
    result.status === 'admitted' && result.attemptId,
    JSON.stringify(result),
  );
  return { ...s, sent, attemptId: result.attemptId, first: result };
};

/** A blocked foundation, funded again, and its explicit opening start. */
async function startFunded() {
  const s = await blockedFoundation();
  await h.allowance(s.player, '5000000');
  return startOpening(s);
}

const setStatus = (attemptId: string, status: 'held' | 'failed_known') =>
  h.rows('update story_play_attempt set status = $2 where id = $1', [
    attemptId,
    status,
  ]);

const advance = (admissionId: string, authority = h.liveDeps().authority) =>
  financeTransaction(h.db, (tx, fin) =>
    admitOpeningInTransaction(
      tx,
      fin,
      { authority },
      {
        initializationAdmissionId: admissionId,
      },
    ),
  ).then((result) => {
    assert.equal(result.status, 'committed');
    return (
      result as { value: Awaited<ReturnType<typeof admitOpeningInTransaction>> }
    ).value;
  });

/** The automatic opening was blocked for lack of allowance; the player has funds again. */
async function blockedFoundation() {
  const s = await foundation();
  await h.allowance(s.player, '10');
  assert.equal((await advance(s.admissionId)).status, 'blocked');
  return s;
}

test('a blocked live foundation starts only when funded again; the block stays and repeating replays', async () => {
  const s = await blockedFoundation();
  const unfunded = await command(s, 'opening-start', {
    expectedFoundationId: s.foundationId,
  });
  assert.deepEqual(
    await writesNothing(() => unfunded.send()),
    refused('insufficient_allowance'),
  );
  await h.allowance(s.player, '5000000');
  const started = await startOpening(s);
  const [op] = await h.rows<{ purpose: string; mission: string | null }>(
    `select o.purpose::text as purpose, o.live_permission_id as mission
       from usage_operation o join story_play_attempt a on a.usage_operation_id = o.id
      where a.id = $1`,
    [started.attemptId],
  );
  assert.deepEqual(op, { purpose: 'opening', mission: null });
  const [row] = await h.rows<{ block: string | null }>(
    `select opening_block as block from story_play_admission where id = $1`,
    [s.admissionId],
  );
  assert.equal(row?.block, 'funding_unavailable');
  assert.deepEqual(await writesNothing(() => started.sent.send()), {
    ...started.first,
    status: 'replayed',
  });
});

test('a cleared live failure retries explicitly; held, unresolved, foreign, stale and unfunded retries write nothing', async () => {
  const route = { route: LIVE_ROUTE, policy: LIVE_POLICY };
  const s = await startFunded();
  const retryOf = (who: typeof s.player, attemptId: string) =>
    quotedCommand(asH(h), who, s.storyId, 'retry', {
      expectedAttemptId: attemptId,
    });
  const stale = await retryOf(s.player, s.attemptId);
  const sent = await retryOf(s.player, s.attemptId);

  // The operation is still open to new effects.
  await setStatus(s.attemptId, 'failed_known');
  assert.deepEqual(
    await writesNothing(sent.send),
    refused('retry_not_eligible'),
  );
  // An effect of unknown outcome never authorizes another send.
  const physical = await dispatched(asH(h), s.attemptId, route);
  await financeTransaction(h.db, (tx, fin) => physical.observe(tx, fin, null));
  await closeAttemptOperation(asH(h), s.attemptId);
  assert.deepEqual(
    await writesNothing(sent.send),
    refused('retry_not_eligible'),
  );
  // Held is not a known failure.
  await setStatus(s.attemptId, 'held');
  assert.deepEqual(
    await writesNothing(sent.send),
    refused('retry_not_eligible'),
  );
  await setStatus(s.attemptId, 'failed_known');
  // Another member of the story is not the actor of the failed work.
  const other = await h.player('5000000');
  await addMember(h.fx, s.storyId, other.actor.userId);
  const foreign = await retryOf(other, s.attemptId);
  assert.deepEqual(
    await writesNothing(foreign.send),
    refused('retry_not_eligible'),
  );

  // The final charge clears it.
  await financeTransaction(h.db, (tx, fin) =>
    physical.observe(tx, fin, '0.000001'),
  );
  const before = await h.counts();
  const retried = await sent.send();
  assert.ok(retried.status === 'admitted', JSON.stringify(retried));
  const after = await h.counts();
  assert.deepEqual(
    [
      after.story_play_command! - before.story_play_command!,
      after.usage_operation! - before.usage_operation!,
    ],
    [1, 1],
  );
  assert.deepEqual(await writesNothing(() => sent.send()), {
    ...retried,
    status: 'replayed',
  });
  // The quote asked for the predecessor that now has a successor.
  assert.deepEqual(
    await writesNothing(stale.send),
    refused('retry_not_eligible'),
  );
});

test('a cleared live retry is refused without allowance', async () => {
  const s = await startFunded();
  await closeAttemptOperation(asH(h), s.attemptId);
  await setStatus(s.attemptId, 'failed_known');
  const retry = await command(s, 'retry', { expectedAttemptId: s.attemptId });
  await h.allowance(s.player, '10');
  assert.deepEqual(
    await writesNothing(retry.send),
    refused('insufficient_allowance'),
  );
});

test('a story whose configured mode is unavailable is refused, never moved to another transport', async () => {
  const s = await foundation();
  const scriptedOnly = { authority: { scripted: POLICY } };
  const unavailable = refused('execution_mode_unavailable');
  // Automatic advancement keeps the foundation recoverable instead of failing for ever.
  assert.deepEqual(await advance(s.admissionId, scriptedOnly.authority), {
    status: 'blocked',
    storyId: s.storyId,
    block: 'funding_unavailable',
  });
  const quote = await command(s, 'opening-start', {
    expectedFoundationId: s.foundationId,
  });
  assert.deepEqual(
    await writesNothing(() => quote.send(scriptedOnly)),
    unavailable,
  );
  const asked = await quoteCommand(
    h.db,
    { ...scriptedOnly, storyRuntime: h.liveDeps().storyRuntime, keys: KEYS },
    s.player.actor,
    s.storyId,
    {
      purpose: 'opening-start',
      commandKey: randomUUID(),
      tuple: { expectedFoundationId: s.foundationId },
    },
  );
  assert.deepEqual(asked, unavailable);
  // Once the live runtime is back, the explicit start works, and its receipt replays
  // whatever the runtime offers later.
  const started = await startOpening(s);
  assert.deepEqual(await writesNothing(() => started.sent.send(scriptedOnly)), {
    ...started.first,
    status: 'replayed',
  });
});
