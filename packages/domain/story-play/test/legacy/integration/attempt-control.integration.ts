// W6-07 T07: attempt control (bind, writer context, close, publish) and the reconciler
// selections, as the composition role. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL
// only); serial. No model, Temporal or network: the proposal is sealed directly.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { financeTransaction } from '@offscreen/usage/composition';
import { z } from 'zod';
import { AuthorityDenied } from '@offscreen/stories';
import { admitOpeningInTransaction } from '../../../src/legacy/commands/continue-opening.js';
import {
  bindAttempt,
  type RunRef,
} from '../../../src/legacy/writing/attempts/bind.js';
import {
  closeAttempt,
  closeUnboundAttempt,
} from '../../../src/legacy/writing/attempts/close.js';
import { createFence } from '../../../src/legacy/writing/attempts/fence.js';
import { publishAttempt } from '../../../src/legacy/publication/publish-attempt.js';
import { eraseContent } from '../../../src/legacy/content/erase.js';
import { captureBodies } from '../../../src/legacy/writing/steps/capture.js';
import {
  dueOpeningsQuery,
  erasurePendingQuery,
  heldAttemptsQuery,
  pendingStartsQuery,
} from '../../../src/legacy/execution/recovery/queries.js';
import { loadWriterContext } from '../../../src/legacy/writing/context.js';
import { sealProposal } from '../../../src/legacy/publication/submit-proposal.js';
import {
  initProposal,
  openingProposal,
  sealInvocation,
} from '../../fixtures/seal.js';
import { headRow, withMigrator } from '../../fixtures/rows.js';
import {
  createHarness,
  POLICY,
  type Harness,
} from './launch-admission.harness.js';

let h: Harness;
before(async () => {
  h = await createHarness();
});
after(async () => {
  await h.close();
});

async function launched() {
  const player = await h.player();
  const quoted = await h.quote(player);
  const result = await h.launch(player, quoted);
  assert.ok(result.status === 'admitted', JSON.stringify(result));
  const row = headRow(
    await h.rows<{ attemptId: string }>(
      `select attempt_id as "attemptId" from story_play_command
      where actor_user_id = $1 and command_key = $2`,
      [player.actor.userId, quoted.launchId],
    ),
    'launch attempt',
  );
  return { player, storyId: result.storyId, attemptId: row.attemptId };
}

const newRun = (attemptId: string): RunRef => ({
  namespace: 'ns',
  workflowId: `wf-${attemptId}`,
  runId: randomUUID(),
});

async function bind(attemptId: string, run = newRun(attemptId)) {
  const result = await bindAttempt(
    h.db,
    {
      authority: {
        scripted: POLICY,
      },
    },
    { attemptId, run },
  );
  assert.ok(result.status === 'committed', JSON.stringify(result));
  return result.value;
}

async function bound(attemptId: string) {
  const value = await bind(attemptId);
  assert.ok(value.kind === 'bound', JSON.stringify(value));
  return value;
}

const state = async (attemptId: string) =>
  headRow(
    await h.rows<{
      status: string;
      start: string;
      executor: string | null;
      deadline: boolean;
      failure: string | null;
    }>(
      `select status, start_state as start, executor_ref as executor,
              deadline is not null as deadline, failure_code as failure
         from story_play_attempt where id = $1`,
      [attemptId],
    ),
    'attempt state',
  );

const sets = (attemptId: string) =>
  h.rows<{ id: string; collection: string; edition: number }>(
    `select id, collection_id as collection, base_edition::int as edition
       from working_set where attempt_id = $1`,
    [attemptId],
  );

const selected = async (query: ReturnType<typeof pendingStartsQuery>) =>
  (await h.db.execute(query)).rows.map(
    (r) => z.object({ id: z.string() }).parse(r).id,
  );

async function identity(
  attemptId: string,
  b: Awaited<ReturnType<typeof bound>>,
) {
  const set = headRow(await sets(attemptId), 'working set');
  const admission = headRow(
    await h.rows<{ revision: number; intent: string }>(
      `select configuration_revision::int as revision, intent from story_play_admission where id = $1`,
      [b.admissionId],
    ),
    'admission revision',
  );
  return {
    storyId: b.storyId,
    attemptId,
    executorRef: b.executorRef,
    purpose: b.purpose,
    intent: admission.intent,
    configurationRevision: admission.revision,
    baseEdition: set.edition,
    collectionId: set.collection,
    setId: set.id,
  };
}

/** Context, seal, close, publish: the order of the attempt workflow after its turn. */
async function sealAndPublish(
  attemptId: string,
  b: Awaited<ReturnType<typeof bound>>,
) {
  const id = await identity(attemptId, b);
  const context = await loadWriterContext(h.db, id);
  assert.equal(context.userId, b.userId);
  assert.ok(context.profileBody.length > 0);
  const proposal =
    b.purpose === 'initialization'
      ? initProposal()
      : openingProposal({ kind: 'direct', text: 'The bell rings once.' });
  await sealProposal(
    {
      db: h.db,
      ...id,
      deadline: new Date(Date.now() + 10 * 60_000),
      fence: createFence({
        storyId: b.storyId,
        userId: b.userId,
        attemptId,
        executorRef: b.executorRef,
      }),
    },
    proposal,
    sealInvocation().invocation,
    new AbortController().signal,
  );
  const input = { attemptId, executorRef: b.executorRef };
  const closed = await closeAttempt(h.db, {
    ...input,
    outcome: { failureCode: 'unused' },
  });
  assert.deepEqual(closed, { status: 'committed', value: { kind: 'sealed' } });
  const published = await publishAttempt(h.db, input);
  assert.ok(published.kind === 'published', JSON.stringify(published));
  assert.equal(published.replayed, false);
  const again = await publishAttempt(h.db, input);
  assert.deepEqual(again, { ...published, replayed: true });
  assert.equal((await state(attemptId)).status, 'published');
  return { context, published };
}

test('bind writes executor, deadline and one working set; replay keeps it', async () => {
  const l = await launched();
  const run = newRun(l.attemptId);
  const first = await bind(l.attemptId, run);
  assert.ok(first.kind === 'bound', JSON.stringify(first));
  const row = await state(l.attemptId);
  assert.deepEqual(
    [row.status, row.start, row.executor, row.deadline],
    ['running', 'started', first.executorRef, true],
  );
  const set = await sets(l.attemptId);
  assert.equal(set.length, 1);
  assert.deepEqual(await bind(l.attemptId, run), first);
  assert.deepEqual(await sets(l.attemptId), set);
  assert.deepEqual(await bind(l.attemptId), {
    kind: 'refused',
    reason: 'run_conflict',
  });
});

const writerOf = (attemptId: string, b: Awaited<ReturnType<typeof bound>>) => ({
  storyId: b.storyId,
  userId: b.userId,
  attemptId,
  executorRef: b.executorRef,
});

test('a pending erasure refuses bind and capture; both closes still work', async () => {
  const l = await launched();
  const run = newRun(l.attemptId);
  const b = await bind(l.attemptId, run);
  assert.ok(b.kind === 'bound', JSON.stringify(b));
  const writer = writerOf(l.attemptId, b);
  const body = {
    text: `erase me ${randomUUID()}`,
    mediaType: 'text/plain',
  };
  const captured = headRow(
    await captureBodies(h.db, writer, [body]),
    'capture',
  );
  await eraseContent(h.db, l.storyId, captured.digest);

  const refused = { kind: 'refused', reason: 'content-erased' };
  assert.deepEqual(await bind(l.attemptId, run), refused);
  await assert.rejects(
    captureBodies(h.db, writer, [{ ...body, text: 'after' }]),
    AuthorityDenied,
  );
  const failed = {
    status: 'committed',
    value: { kind: 'failed_known', failureCode: 'content-erased' },
  };
  const outcome = { failureCode: 'content-erased' };
  assert.deepEqual(
    await closeAttempt(h.db, {
      attemptId: l.attemptId,
      executorRef: b.executorRef,
      outcome,
    }),
    failed,
  );

  const u = await launched();
  await h.rows(
    'update story_play_attempt set erasure_pending_at = now() where id = $1',
    [u.attemptId],
  );
  assert.deepEqual(await bind(u.attemptId), refused);
  assert.equal((await state(u.attemptId)).executor, null);
  assert.deepEqual(await sets(u.attemptId), []);
  assert.deepEqual(
    await closeUnboundAttempt(h.db, { attemptId: u.attemptId, outcome }),
    failed,
  );
});

test('close with nothing spent is failed_known and replays; unbound close too', async () => {
  const l = await launched();
  const b = await bound(l.attemptId);
  const input = {
    attemptId: l.attemptId,
    executorRef: b.executorRef,
    outcome: { failureCode: 'turn_failed' },
  };
  const expected = {
    status: 'committed',
    value: { kind: 'failed_known', failureCode: 'turn_failed' },
  };
  assert.deepEqual(await closeAttempt(h.db, input), expected);
  assert.deepEqual(await closeAttempt(h.db, input), expected);

  const u = await launched();
  assert.deepEqual(
    await closeUnboundAttempt(h.db, {
      attemptId: u.attemptId,
      outcome: { failureCode: 'turn_failed' },
    }),
    expected,
  );
});

test('initialization and opening: context, seal, publish; due opening selection', async () => {
  const l = await launched();
  const init = await sealAndPublish(l.attemptId, await bound(l.attemptId));
  assert.match(init.context.missionContext, /<premise>/);
  const initAdmission = headRow(
    await h.rows<{ id: string; policy: string }>(
      `select id, opening_policy as policy from story_play_admission where story_id = $1`,
      [l.storyId],
    ),
    'initialization admission',
  );
  assert.equal(initAdmission.policy, 'continue');
  assert.ok((await selected(dueOpeningsQuery())).includes(initAdmission.id));

  const advanced = await financeTransaction(h.db, (tx, fin) =>
    admitOpeningInTransaction(tx, fin, h.deps(), {
      initializationAdmissionId: initAdmission.id,
    }),
  );
  if (advanced.status !== 'committed' || advanced.value.status !== 'admitted') {
    assert.fail(`${JSON.stringify(advanced)} ${h.errors.join()}`);
  }
  assert.ok(!(await selected(dueOpeningsQuery())).includes(initAdmission.id));
  const attemptId = advanced.value.attemptId;
  const opening = await sealAndPublish(attemptId, await bound(attemptId));
  assert.match(opening.context.missionContext, /committed foundation/);
});

test('reconciler selections: pending after 30 s, held, erasure pending', async () => {
  const l = await launched();
  assert.ok(!(await selected(pendingStartsQuery())).includes(l.attemptId));
  await h.rows(
    `update story_play_attempt set start_requested_at = now() - interval '31 seconds' where id = $1`,
    [l.attemptId],
  );
  assert.ok((await selected(pendingStartsQuery())).includes(l.attemptId));
  const b = await bound(l.attemptId);
  assert.ok(!(await selected(pendingStartsQuery())).includes(l.attemptId));

  // Captured while the attempt may still write.
  const text = `erase me ${randomUUID()}`;
  await captureBodies(h.db, writerOf(l.attemptId, b), [
    { text, mediaType: 'text/plain' },
  ]);

  // Selection only: the row is set held directly; the close predicate has unit cases.
  assert.ok(!(await selected(heldAttemptsQuery())).includes(l.attemptId));
  await h.rows(`update story_play_attempt set status = 'held' where id = $1`, [
    l.attemptId,
  ]);
  assert.ok((await selected(heldAttemptsQuery())).includes(l.attemptId));

  assert.ok(!(await selected(erasurePendingQuery())).includes(l.attemptId));
  await eraseContent(
    h.db,
    l.storyId,
    createHash('sha256').update(text).digest('hex'),
  );
  assert.ok((await selected(erasurePendingQuery())).includes(l.attemptId));
});

test('an attempt funded on another transport than its story mode is refused at bind', async () => {
  const { storyId, attemptId } = await launched();
  const setMode = (mode: string) =>
    withMigrator(h.fx, (c) =>
      c.query(
        `update story_play_admission set execution_mode = $2 where story_id = $1 and base_sequence = 0`,
        [storyId, mode],
      ),
    );
  await setMode('live');
  try {
    const result = await bindAttempt(
      h.db,
      {
        authority: {
          scripted: POLICY,
        },
      },
      { attemptId, run: newRun(attemptId) },
    );
    assert.ok(result.status === 'committed', JSON.stringify(result));
    assert.deepEqual(result.value, {
      kind: 'refused',
      reason: 'manifest_mismatch',
    });
  } finally {
    await setMode('scripted');
  }
});
