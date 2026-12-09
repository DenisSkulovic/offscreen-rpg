// Ordinary live gameplay through database-backed payer authority (no env designation).
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { financeTransaction } from '@offscreen/usage/composition';
import { admitDecision } from '../../src/commands/decision.js';
import { admitOpeningInTransaction } from '../../src/commands/continue-opening.js';
import {
  openManaged,
  publish,
  sealFoundation,
  sealPassage,
  prepareOf,
} from '../fixtures/publish.js';
import { quoteCommand } from '../../src/commands/quotes.js';
import {
  closeAttemptOperation,
  KEYS,
  type Harness,
} from './launch-admission.harness.js';
import {
  createLiveActivateHarness,
  LIVE_POLICY,
  type LiveActivateHarness,
} from './live-activate.harness.js';

let h: LiveActivateHarness;

before(async () => {
  h = await createLiveActivateHarness();
});
after(async () => {
  await h?.close();
});

const asHarness = (target: LiveActivateHarness) => target as unknown as Harness;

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
    await closeAttemptOperation(asHarness(h), launch.attemptId!);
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

  await closeAttemptOperation(asHarness(h), launch.attemptId!);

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
  await closeAttemptOperation(asHarness(h), opening.value.attemptId!);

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
  await closeAttemptOperation(asHarness(h), decision.attemptId);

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
  await closeAttemptOperation(asHarness(h), launch.attemptId!);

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
