// WVW-07 T06b native suite: admission, replay and the write fence. Requires DB_TEST_ADMIN_URL
// (disposable PostgreSQL only); serial. Command behaviour runs through the funded operations;
// table constraints and the fence use seeded rows.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setCapabilities, removeMember } from '@offscreen/stories';
import type { Db } from '@offscreen/db';
import { financeTransaction } from '@offscreen/usage/composition';
import { Client } from 'pg';
import {
  IsolationLevelRefused,
  requireReadCommitted,
} from '../../../src/legacy/commands/transaction.js';
import { STORY_COMMAND_LOCK_CLASS } from '../../../src/legacy/commands/receipts.js';
import { launchStory } from '../../../src/legacy/commands/launch.js';
import {
  quotePayloadSchema,
  signQuote,
} from '../../../src/legacy/commands/quote-token.js';
import {
  quoteCommand,
  selectionDigest,
} from '../../../src/legacy/commands/quotes.js';
import { admitRetry } from '../../../src/legacy/commands/run-command.js';
import { createFence } from '../../../src/legacy/writing/attempts/fence.js';
import {
  addMember,
  bob,
  bounded,
  headRow,
  insertAttempt,
  queryRows,
  recordExecutor,
  seedNextAdmission,
  seedStory,
  setAttemptStatus,
} from '../../fixtures/rows.js';
import { withTransaction } from '../../fixtures/db-override.js';
import { seedPassage } from '../../fixtures/publication.js';
import {
  closeAttemptOperation,
  commandDeps,
  createHarness,
  holding,
  KEYS,
  SCRIPTED_DEV_AUTHORITY,
  SCRIPTED_DEV_RUNTIME,
  launchedRef,
  overlap,
  quotedCommand,
  type Harness,
  type LaunchedRef,
  type Player,
  type Quoted,
} from './launch-admission.harness.js';

let h: Harness;
let admin: Client;

before(async () => {
  h = await createHarness();
  admin = new Client({ connectionString: h.fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  await admin.end().catch(() => undefined);
  await h.close();
});

interface CountRow extends Record<string, unknown> {
  c: number;
}

interface InitializationAdmissionRow extends Record<string, unknown> {
  purpose: string;
  base_sequence: number;
  publication_sequence: number;
  publication_kind: string;
  publication_provenance: string;
  opening_policy: string;
}

interface AttemptRow extends Record<string, unknown> {
  ordinal: number;
  status: string;
  executor_ref: string | null;
}

interface PreparedAdmissionRow extends Record<string, unknown> {
  id: string;
  publication_provenance: string;
}

interface RetryAttemptRow extends Record<string, unknown> {
  ordinal: number;
  status: string;
}

interface StoryMemberRow extends Record<string, unknown> {
  id: string;
}

const rows = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => queryRows<T>(admin, text, params);
const count = async (table: string, where = 'true', params: unknown[] = []) =>
  headRow(
    await rows<CountRow>(
      `select count(*)::int as c from ${table} where ${where}`,
      params,
    ),
    `count ${table}`,
  ).c;

const refused = (code: string) => ({ status: 'refused', code });

/** No table that a command may write has changed. */
async function writesNothing<T>(run: () => Promise<T>): Promise<T> {
  const before = await h.counts();
  const result = await run();
  assert.deepEqual(await h.counts(), before);
  return result;
}

/** A launched story whose initialization attempt failed and whose operation is closed. */
async function clearedFailure(player?: Player): Promise<LaunchedRef> {
  const s = await launchedRef(h, 'continue', player);
  await setAttemptStatus(h.fx, s.attemptId, 'failed_known');
  await closeAttemptOperation(h, s.attemptId);
  return s;
}

const retryOf = (s: LaunchedRef, expectedAttemptId = s.attemptId) =>
  quotedCommand(h, s.player, s.storyId, 'retry', { expectedAttemptId });

test('launch admits one story, admission, attempt and receipt; the attempt starts without an executor', async () => {
  const l = await launchedRef(h);
  assert.equal(await count('story', 'id = $1', [l.storyId]), 1);
  const adm = headRow(
    await rows<InitializationAdmissionRow>(
      'select purpose, base_sequence, publication_sequence, publication_kind, publication_provenance, opening_policy from story_play_admission where id = $1',
      [l.admissionId],
    ),
    'initialization admission',
  );
  assert.deepEqual(adm, {
    purpose: 'initialization',
    base_sequence: 0,
    publication_sequence: 1,
    publication_kind: 'foundation',
    publication_provenance: 'generated',
    opening_policy: 'continue',
  });
  const att = headRow(
    await rows<AttemptRow>(
      'select ordinal, status, executor_ref from story_play_attempt where id = $1',
      [l.attemptId],
    ),
    'initialization attempt',
  );
  assert.deepEqual(att, { ordinal: 1, status: 'running', executor_ref: null });
  assert.equal(
    await count('story_play_command', 'admission_id = $1', [l.admissionId]),
    1,
  );
});

test('prepared-opening admission creates no attempt and no retry', async () => {
  const p = await h.player();
  const result = await h.launch(p, await h.quotePrepared(p));
  assert.ok(result.status === 'admitted', JSON.stringify([result, h.errors]));
  assert.equal(result.attemptId, null);
  const adm = headRow(
    await rows<PreparedAdmissionRow>(
      'select id, publication_provenance from story_play_admission where story_id = $1',
      [result.storyId],
    ),
    'prepared admission',
  );
  assert.equal(adm.publication_provenance, 'authored');
  assert.equal(
    await count('story_play_attempt', 'admission_id = $1', [adm.id]),
    0,
  );
  // With no attempt there is nothing to retry: not even a price is offered.
  const quote = await writesNothing(() =>
    quoteCommand(
      h.db,
      {
        authority: SCRIPTED_DEV_AUTHORITY,
        storyRuntime: SCRIPTED_DEV_RUNTIME,
        keys: KEYS,
      },
      p.actor,
      result.storyId,
      {
        purpose: 'retry',
        commandKey: randomUUID(),
        tuple: { expectedAttemptId: randomUUID() },
      },
    ),
  );
  assert.deepEqual(quote, refused('retry_not_eligible'));
});

test('retry branch: a cleared known failure admits attempt 2; a live, sealed or held predecessor is not retryable', async () => {
  const s = await launchedRef(h);
  const early = await retryOf(s);
  assert.deepEqual(
    await writesNothing(early.send),
    refused('retry_not_eligible'),
  );
  await setAttemptStatus(h.fx, s.attemptId, 'failed_known');
  await closeAttemptOperation(h, s.attemptId);
  const retry = await retryOf(s);
  const r = await retry.send();
  assert.ok(r.status === 'admitted', JSON.stringify([r, h.errors]));
  assert.equal(r.admissionId, s.admissionId);
  assert.notEqual(r.attemptId, s.attemptId);
  const att = headRow(
    await rows<RetryAttemptRow>(
      'select ordinal, status from story_play_attempt where id = $1',
      [r.attemptId],
    ),
    'retry attempt',
  );
  assert.deepEqual(att, { ordinal: 2, status: 'running' });
  // The same retry key replays the same receipt without a third attempt.
  assert.deepEqual(await writesNothing(() => retry.send()), {
    ...r,
    status: 'replayed',
  });
  // Attempt 2 is live: neither it nor its predecessor can be retried, nor once it is sealed.
  const liveAttemptId = r.attemptId;
  assert.ok(liveAttemptId);
  const refusedRetries = async () => {
    for (const attemptId of [s.attemptId, liveAttemptId]) {
      const next = await retryOf(s, attemptId);
      assert.deepEqual(
        await writesNothing(next.send),
        refused('retry_not_eligible'),
      );
    }
  };
  await refusedRetries();
  for (const status of ['sealed', 'held']) {
    await setAttemptStatus(h.fx, r.attemptId, status);
    await refusedRetries();
  }
  assert.equal(
    await count('story_play_attempt', 'admission_id = $1', [s.admissionId]),
    2,
  );
});

test('a retry of an admission whose composition no longer holds is refused before a new operation opens', async () => {
  const s = await clearedFailure();
  await admin.query(
    'update story_play_admission set composition_digest = $1 where id = $2',
    ['0'.repeat(64), s.admissionId],
  );
  const retry = await retryOf(s);
  assert.deepEqual(
    await writesNothing(retry.send),
    refused('retry_not_eligible'),
  );
});

test('a retry with a different intent under the same key is operation-conflict', async () => {
  const s = await clearedFailure();
  const retry = await retryOf(s);
  assert.equal((await retry.send()).status, 'admitted', h.errors.join());
  assert.deepEqual(
    await writesNothing(() =>
      admitRetry(h.db, commandDeps(h), s.player.actor, {
        ...retry.request,
        expectedAttemptId: randomUUID(),
      }),
    ),
    refused('operation_conflict'),
  );
});

test('one live attempt per admission: a second running or sealed attempt violates the partial unique', async () => {
  const l = await seedStory(h.fx);
  await assert.rejects(
    insertAttempt(admin, l.admissionId, 2),
    (e: { code?: string; constraint?: string }) =>
      e.code === '23505' && e.constraint === 'story_play_attempt_one_live_key',
  );
  // Control: once the first attempt is terminal a second row is accepted.
  assert.ok(l.attemptId);
  await setAttemptStatus(h.fx, l.attemptId, 'failed_known');
  await insertAttempt(admin, l.admissionId, 2);
});

/** The launch database of `h`, keeping the transaction's locks until `hold` resolves. */
const heldDb = (hold: () => Promise<void>): Db =>
  withTransaction(h.db, (body, config) =>
    h.db.transaction(async (tx) => {
      const value = await body(tx);
      await hold();
      return value;
    }, config),
  );

const launchOn = (db: Db, p: Player, q: Quoted) =>
  launchStory(db, h.deps(), p.actor, {
    launchId: q.launchId,
    selection: q.selection,
    quoteToken: q.quoteToken,
  });

async function oneReceipt(
  p: Player,
  launchId: string,
  [first, second]: [
    Awaited<ReturnType<typeof launchStory>>,
    Awaited<ReturnType<typeof launchStory>>,
  ],
): Promise<void> {
  assert.ok(first.status === 'admitted', JSON.stringify([first, h.errors]));
  assert.deepEqual(second, { ...first, status: 'replayed' });
  assert.equal(
    await count(
      'story_play_command',
      'actor_user_id = $1 and command_key = $2',
      [p.actor.userId, launchId],
    ),
    1,
  );
}

test('a second funded launch waits for the uncommitted winner and replays its receipt', async () => {
  const p = await h.player();
  const q = await h.quote(p);
  const results = await overlap(
    h,
    (hold) => h.launch(p, q, { financeTransaction: holding(hold) }),
    () => h.launch(p, q),
  );
  await oneReceipt(p, q.launchId, results);
});

test('the second connection waits on the command-key lock and replays after the first commits', async () => {
  // A prepared launch takes no finance lock, so the command key is what serializes it.
  const p = await h.player();
  const q = await h.quotePrepared(p);
  const results = await overlap(
    h,
    (hold) => launchOn(heldDb(hold), p, q),
    () => launchOn(h.db, p, q),
    async () => {
      assert.equal(
        await count(
          'pg_locks',
          `locktype = 'advisory' and not granted and classid::bigint = $1`,
          [STORY_COMMAND_LOCK_CLASS],
        ),
        1,
      );
    },
  );
  await oneReceipt(p, q.launchId, results);
});

test('a launch with settings above the ceiling is refused and writes nothing', async () => {
  const p = await h.player();
  const q = await h.quote(p);
  assert.ok(q.selection.kind === 'custom');
  const selection = {
    ...q.selection,
    creativeSettings: {
      ...q.selection.creativeSettings,
      inventionPreset: 'custom' as const,
      inventionCeiling: {
        ...q.selection.creativeSettings.inventionCeiling,
        places: 'reference-only' as const,
      },
    },
  };
  const encoded = q.quoteToken.split('.')[0];
  assert.ok(encoded);
  const payload = quotePayloadSchema.parse(
    JSON.parse(Buffer.from(encoded, 'base64url').toString('latin1')),
  );
  const quoteToken = signQuote(KEYS, {
    ...payload,
    selectionDigest: selectionDigest(selection),
  });
  assert.deepEqual(
    await writesNothing(() => h.launch(p, { ...q, selection, quoteToken })),
    refused('invalid_selection'),
  );
});

test('a removed participant replaying is refused before the receipt intent is read', async () => {
  const p = await h.player();
  const q = await h.quote(p);
  const l = await h.launch(p, q);
  assert.ok(l.status === 'admitted', JSON.stringify([l, h.errors]));
  await addMember(h.fx, l.storyId, 'bob', [true, true, true]);
  assert.deepEqual(
    await setCapabilities(h.fx.runtime, bob, {
      storyId: l.storyId,
      userId: p.actor.userId,
      canAdmin: false,
      canRead: false,
      canPlay: false,
    }),
    { kind: 'updated' },
  );
  // Identical replay: not available, not the receipt.
  assert.deepEqual(
    await writesNothing(() => h.launch(p, q)),
    refused('not_available'),
  );
  // A different intent would be operation_conflict for a current participant; the
  // refusal here proves the intent was never compared.
  assert.deepEqual(
    await writesNothing(() =>
      h.launch(p, q, {}, { selection: { ...q.selection, inspect: true } }),
    ),
    refused('not_available'),
  );
  // A retry by a stranger is refused the same way.
  const stranger = await h.player();
  assert.deepEqual(
    await writesNothing(() =>
      admitRetry(h.db, commandDeps(h), stranger.actor, {
        storyId: l.storyId,
        operationId: randomUUID(),
        quoteToken: q.quoteToken,
        expectedAttemptId: l.attemptId,
      }),
    ),
    refused('not_available'),
  );
});

test('a command outside READ COMMITTED is refused and writes nothing', async () => {
  const isRefusal = (error: unknown) =>
    error instanceof IsolationLevelRefused && error.found === 'repeatable read';
  const repeatable = { isolationLevel: 'repeatable read' } as const;
  await assert.rejects(
    h.db.transaction(requireReadCommitted, repeatable),
    isRefusal,
  );
  await h.db.transaction(requireReadCommitted, {
    isolationLevel: 'read committed',
  });

  // Each composer checks first: the finance lock handle is never reached.
  const repeatableReadDb = (db: Db): Db =>
    withTransaction(db, (body) => db.transaction(body, repeatable));
  const inRepeatableRead: typeof financeTransaction = (db, body) =>
    financeTransaction(repeatableReadDb(db), body);
  const p = await h.player();
  const q = await h.quote(p);
  await writesNothing(() =>
    assert.rejects(
      h.launch(p, q, { financeTransaction: inRepeatableRead }),
      isRefusal,
    ),
  );
  const prepared = await h.quotePrepared(p);
  const forced = repeatableReadDb(h.db);
  await writesNothing(() =>
    assert.rejects(launchOn(forced, p, prepared), isRefusal),
  );
  const s = await clearedFailure();
  const retry = await retryOf(s);
  await writesNothing(() =>
    assert.rejects(
      retry.send({ financeTransaction: inRepeatableRead }),
      isRefusal,
    ),
  );
  // Control: the same commands are admitted at READ COMMITTED.
  assert.equal((await h.launch(p, q)).status, 'admitted', h.errors.join());
  assert.equal((await retry.send()).status, 'admitted', h.errors.join());
});

test('Stories removeMember of a member who admitted succeeds and the admission remains', async () => {
  const l = await seedStory(h.fx);
  await addMember(h.fx, l.storyId, 'bob', [true, true, true]);
  // Alice admitted the launch; Bob (an admin) removes her.
  const removed = await removeMember(h.fx.runtime, bob, {
    storyId: l.storyId,
    userId: 'alice',
  });
  assert.equal((removed as { kind: string }).kind, 'removed');
  assert.equal(
    await count('story_play_admission', 'id = $1', [l.admissionId]),
    1,
  );
  assert.equal(
    await count('story_member', 'story_id = $1 and user_id = $2', [
      l.storyId,
      'alice',
    ]),
    0,
  );
});

test('retry concurrent with Stories removeMember or setCapabilities completes or refuses without deadlock', async () => {
  for (let i = 0; i < 12; i++) {
    const s = await clearedFailure();
    const userId = s.player.actor.userId;
    await addMember(h.fx, s.storyId, 'bob', [true, true, true]);
    const retry = await retryOf(s);
    const mutate =
      i % 2 === 0
        ? () => removeMember(h.fx.runtime, bob, { storyId: s.storyId, userId })
        : () =>
            setCapabilities(h.fx.runtime, bob, {
              storyId: s.storyId,
              userId,
              canAdmin: false,
              canRead: true,
              canPlay: false,
            });
    const before = await count('usage_operation');
    const results = await bounded(Promise.allSettled([retry.send(), mutate()]));
    for (const r of results) {
      if (r.status === 'rejected') {
        assert.fail(
          `unexpected rejection (code ${String(r.reason instanceof Error && 'code' in r.reason ? r.reason.code : undefined)}): ${String(r.reason)}`,
        );
      }
    }
    const first = results[0];
    assert.ok(first.status === 'fulfilled');
    const ra = first.value;
    if (ra.status !== 'admitted') {
      assert.deepEqual(ra, refused('not_available'), h.errors.join());
    }
    const added = ra.status === 'admitted' ? 1 : 0;
    assert.equal(
      await count('story_play_attempt', 'admission_id = $1', [s.admissionId]),
      1 + added,
    );
    assert.equal(await count('usage_operation'), before + added);
  }
});

test('the fence admits the exact executor of a running attempt and refuses sealed, foreign and unstarted attempts', async () => {
  const l = await seedStory(h.fx);
  assert.ok(l.attemptId);
  const identity = {
    storyId: l.storyId,
    userId: 'alice',
    attemptId: l.attemptId,
    executorRef: 'exec-1',
  };
  const run = (id: typeof identity) =>
    h.fx.runtime.transaction(async (tx) => createFence(id)(tx));
  const denied = (id: typeof identity) =>
    assert.rejects(
      run(id),
      (e) => e instanceof Error && e.name === 'AuthorityDenied',
    );
  // Start pending: no executor recorded yet.
  await denied(identity);
  await recordExecutor(h.fx, l.attemptId, 'exec-1');
  const grant = await run(identity);
  assert.equal(grant.attemptId, l.attemptId);
  assert.equal(grant.admissionId, l.admissionId);
  assert.equal(grant.ordinal, 1);
  // A foreign executor_ref.
  await denied({ ...identity, executorRef: 'exec-2' });
  // A foreign story id with the right attempt.
  const other = await seedStory(h.fx);
  await denied({ ...identity, storyId: other.storyId });
  // A sealed attempt.
  await setAttemptStatus(h.fx, l.attemptId, 'sealed');
  await denied(identity);
  // A non-member.
  await setAttemptStatus(h.fx, l.attemptId, 'running');
  await denied({ ...identity, userId: 'carol' });
});

test('CHECK refusals by raw insert: each purpose takes only its own base, policy, block and choice', async () => {
  const l = await seedStory(h.fx, { openingPolicy: 'hold' });
  const member = headRow(
    await rows<StoryMemberRow>(
      'select id from story_member where story_id = $1 and user_id = $2',
      [l.storyId, 'alice'],
    ),
    'story member',
  );
  const insert = (v: {
    purpose: string;
    base: number;
    baseKind: string | null;
    policy?: string | null;
    block?: string | null;
    chosen?: number | null;
  }) =>
    admin.query(
      `insert into story_play_admission (id, story_id, purpose, base_sequence, base_kind, opening_policy, opening_block, chosen_option_ordinal, member_id, configuration_revision, intent, execution_mode)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, 'x', $10)`,
      [
        randomUUID(),
        l.storyId,
        v.purpose,
        v.base,
        v.baseKind,
        v.policy ?? null,
        v.block ?? null,
        v.chosen ?? null,
        member.id,
        v.base === 0 ? 'scripted' : null,
      ],
    );
  const prepared = { purpose: 'prepared-opening', base: 0, baseKind: null };
  const continuation = {
    purpose: 'continuation',
    base: 2,
    baseKind: 'passage',
    chosen: 0,
  };
  const refusals: [Parameters<typeof insert>[0], string][] = [
    [{ purpose: 'opening', base: 0, baseKind: 'foundation' }, 'base_zero'],
    [{ ...continuation, base: 1, baseKind: 'foundation' }, 'base_kind'],
    [{ ...continuation, base: 1, policy: 'hold' }, 'opening_policy'],
    [{ purpose: 'initialization', base: 0, baseKind: null }, 'opening_policy'],
    [
      { purpose: 'initialization', base: 1, baseKind: null, policy: 'hold' },
      'base_zero',
    ],
    [{ ...prepared, policy: 'continue' }, 'opening_policy'],
    [{ ...prepared, block: 'funding_unavailable' }, 'opening_block'],
    [{ ...prepared, chosen: 0 }, 'chosen_option'],
    [{ ...prepared, baseKind: 'foundation' }, 'base_kind'],
    [{ ...continuation, chosen: null }, 'chosen_option'],
    [{ ...continuation, chosen: -1 }, 'chosen_option'],
    [{ purpose: 'epilogue', base: 1, baseKind: null }, 'purpose'],
  ];
  for (const [values, check] of refusals) {
    await assert.rejects(
      insert(values),
      (e: { code?: string; constraint?: string }) =>
        e.code === '23514' &&
        e.constraint === `story_play_admission_${check}_check`,
      `${check}: ${JSON.stringify(values)}`,
    );
  }
  // Controls: an initialization may carry a block, and a continuation on a passage is accepted.
  await admin.query(
    "update story_play_admission set opening_block = 'consent_expired' where id = $1",
    [l.admissionId],
  );
  const p = await seedPassage(h.fx, admin);
  const next = await seedNextAdmission(h.fx, p.storyId, 0);
  assert.equal(
    await count(
      'story_play_admission',
      `id = $1 and purpose = 'continuation'`,
      [next.admissionId],
    ),
    1,
  );
});
