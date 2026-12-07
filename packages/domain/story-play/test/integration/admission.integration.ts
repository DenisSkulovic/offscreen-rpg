// WVW-07 T06b native suite: admission, replay and the write fence. Requires DB_TEST_ADMIN_URL
// (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from 'pg';
import { removeMember, setCapabilities } from '@offscreen/stories';
import {
  admitInTransaction,
  IsolationLevelRefused,
} from '../../src/admission/admit.js';
import { createFence } from '../../src/attempts/fence.js';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import {
  addMember,
  admit,
  admitted,
  alice,
  bob,
  carol,
  launchCommand,
  launchStory,
  newProfile,
  recordExecutor,
  retryCommand,
  setAttemptStatus,
  key,
} from '../fixtures/rows.js';
import { insertPublication } from '../fixtures/publication.js';

let fx: StoryPlayFixture;
let admin: Client;

before(async () => {
  fx = await provision();
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  await admin?.end().catch(() => undefined);
  await fx?.cleanup();
});

const rows = async (text: string, params: unknown[] = []) =>
  (await admin.query(text, params)).rows;
const count = async (table: string, where = 'true', params: unknown[] = []) =>
  (
    await rows(`select count(*)::int as c from ${table} where ${where}`, params)
  )[0].c as number;

async function bounded<T>(p: Promise<T>, ms = 20000): Promise<T> {
  return Promise.race([
    p,
    sleep(ms).then(() => {
      throw new Error(`timed out after ${ms} ms (deadlock?)`);
    }),
  ]);
}

test('launch admits one story, admission, attempt and receipt; the attempt starts without an executor', async () => {
  const l = await launchStory(fx);
  assert.equal(await count('story', 'id = $1', [l.storyId]), 1);
  const [adm] = await rows(
    'select purpose, base_sequence, publication_sequence, publication_kind, publication_provenance, opening_policy from story_play_admission where id = $1',
    [l.admissionId],
  );
  assert.deepEqual(adm, {
    purpose: 'initialization',
    base_sequence: 0,
    publication_sequence: 1,
    publication_kind: 'foundation',
    publication_provenance: 'generated',
    opening_policy: 'continue',
  });
  const [att] = await rows(
    'select ordinal, status, executor_ref from story_play_attempt where id = $1',
    [l.attemptId],
  );
  assert.deepEqual(att, { ordinal: 1, status: 'running', executor_ref: null });
  assert.equal(
    await count('story_play_command', 'admission_id = $1', [l.admissionId]),
    1,
  );
});

test('prepared-opening admission creates no attempt and no retry', async () => {
  const pin = await newProfile(fx.runtime, 'alice');
  const r = await admitted(
    fx.runtime,
    launchCommand(alice, pin, {
      purpose: 'prepared-opening',
      openingPolicy: undefined,
    }),
  );
  assert.equal(r.attemptId, null);
  assert.equal(
    await count('story_play_attempt', 'admission_id = $1', [r.admissionId]),
    0,
  );
  const [adm] = await rows(
    'select publication_provenance from story_play_admission where id = $1',
    [r.admissionId],
  );
  assert.equal(adm.publication_provenance, 'authored');
  const retry = await admit(fx.runtime, retryCommand(alice, r));
  assert.deepEqual(retry, { kind: 'not-retryable' });
});

test('retry branch: a known failure admits attempt 2; a live or sealed predecessor is not retryable', async () => {
  const l = await launchStory(fx);
  assert.deepEqual(await admit(fx.runtime, retryCommand(alice, l)), {
    kind: 'not-retryable',
  });
  await setAttemptStatus(fx, l.attemptId!, 'failed_known');
  const cmd = retryCommand(alice, l);
  const r = await admit(fx.runtime, cmd);
  assert.equal(r.kind, 'admitted', JSON.stringify(r));
  if (r.kind !== 'admitted') return;
  assert.equal(r.admissionId, l.admissionId);
  assert.notEqual(r.attemptId, l.attemptId);
  const [att] = await rows(
    'select ordinal, status from story_play_attempt where id = $1',
    [r.attemptId],
  );
  assert.deepEqual(att, { ordinal: 2, status: 'running' });
  // The same retry key replays the same receipt without a third attempt.
  const again = await admit(fx.runtime, cmd);
  assert.deepEqual(again, {
    kind: 'replayed',
    storyId: l.storyId,
    admissionId: l.admissionId,
    attemptId: r.attemptId,
  });
  assert.equal(
    await count('story_play_attempt', 'admission_id = $1', [l.admissionId]),
    2,
  );
  // Attempt 2 is live: a further retry is refused.
  assert.deepEqual(await admit(fx.runtime, retryCommand(alice, l)), {
    kind: 'not-retryable',
  });
  await setAttemptStatus(fx, r.attemptId!, 'sealed');
  assert.deepEqual(await admit(fx.runtime, retryCommand(alice, l)), {
    kind: 'not-retryable',
  });
});

test('one live attempt per admission: a second running or sealed attempt violates the partial unique', async () => {
  const l = await launchStory(fx);
  await assert.rejects(
    admin.query(
      "insert into story_play_attempt (id, admission_id, ordinal, status) values ($1, $2, 2, 'running')",
      [randomUUID(), l.admissionId],
    ),
    (e: { code?: string; constraint?: string }) =>
      e.code === '23505' && e.constraint === 'story_play_attempt_one_live_key',
  );
  // Control: once the first attempt is terminal a second row is accepted.
  await setAttemptStatus(fx, l.attemptId!, 'failed_known');
  await admin.query(
    "insert into story_play_attempt (id, admission_id, ordinal, status) values ($1, $2, 2, 'running')",
    [randomUUID(), l.admissionId],
  );
});

test('two connections sending the identical launch yield one story, admission, attempt and receipt with one receipt for both', async () => {
  const pin = await newProfile(fx.runtime, 'alice');
  for (let i = 0; i < 5; i++) {
    const cmd = launchCommand(alice, pin);
    const [a, b] = await bounded(
      Promise.all([admit(fx.runtime, cmd), admit(fx.runtime, cmd)]),
    );
    const kinds = [a.kind, b.kind].sort();
    assert.deepEqual(kinds, ['admitted', 'replayed'], JSON.stringify([a, b]));
    if (
      (a.kind !== 'admitted' && a.kind !== 'replayed') ||
      (b.kind !== 'admitted' && b.kind !== 'replayed')
    )
      throw new Error('unreachable');
    assert.equal(a.storyId, b.storyId);
    assert.equal(a.admissionId, b.admissionId);
    assert.equal(a.attemptId, b.attemptId);
    assert.equal(
      await count('story_play_command', 'command_key = $1', [cmd.commandKey]),
      1,
    );
    assert.equal(
      await count('story_play_admission', 'story_id = $1', [a.storyId]),
      1,
    );
    assert.equal(
      await count('story_play_attempt', 'admission_id = $1', [a.admissionId]),
      1,
    );
    assert.equal(await count('story', 'id = $1', [a.storyId]), 1);
  }
});

test('the second connection waits on the command-key lock and replays after the first commits', async () => {
  const pin = await newProfile(fx.runtime, 'alice');
  const cmd = launchCommand(alice, pin);
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let firstDone!: (v: unknown) => void;
  const first = new Promise((r) => (firstDone = r));
  const a = fx.runtime.transaction(async (tx) => {
    const r = await admitInTransaction(tx, cmd);
    firstDone(r);
    await held;
    return r;
  });
  await first;
  let settled = false;
  const b = admit(fx.runtime, cmd).then((r) => {
    settled = true;
    return r;
  });
  await sleep(500);
  assert.equal(
    settled,
    false,
    'the replay must wait for the uncommitted winner',
  );
  release();
  const [ra, rb] = await bounded(Promise.all([a, b]));
  assert.equal(ra.kind, 'admitted');
  assert.equal(rb.kind, 'replayed');
  assert.equal(
    await count('story_play_command', 'command_key = $1', [cmd.commandKey]),
    1,
  );
});

test('a different intent under the same key is operation-conflict; nothing new is written', async () => {
  const pin = await newProfile(fx.runtime, 'alice');
  const cmd = launchCommand(alice, pin);
  const first = await admitted(fx.runtime, cmd);
  const before = await count('story');
  const different = {
    ...cmd,
    terms: { selection: 'something else' },
  } as typeof cmd;
  assert.deepEqual(await admit(fx.runtime, different), {
    kind: 'operation-conflict',
  });
  const changedStory = {
    ...cmd,
    story: { ...(cmd as { story: object }).story, direction: 'Begin at dusk.' },
  } as typeof cmd;
  assert.deepEqual(await admit(fx.runtime, changedStory), {
    kind: 'operation-conflict',
  });
  assert.equal(await count('story'), before);
  // The identical command still replays the first receipt.
  assert.deepEqual(await admit(fx.runtime, cmd), {
    kind: 'replayed',
    storyId: first.storyId,
    admissionId: first.admissionId,
    attemptId: first.attemptId,
  });
});

test('a launch with settings above the ceiling is invalid-input and writes nothing', async () => {
  const pin = await newProfile(fx.runtime, 'alice');
  const cmd = launchCommand(alice, pin);
  const story = (cmd as unknown as { story: { creativeSettings: object } })
    .story;
  const over = {
    ...cmd,
    story: {
      ...story,
      creativeSettings: {
        ...story.creativeSettings,
        inventionPreset: 'custom',
        inventionCeiling: {
          characters: 'broad',
          places: 'reference-only',
          groups: 'broad',
          worldElements: 'broad',
          history: 'broad',
        },
      },
    },
  } as unknown as typeof cmd;
  const stories = await count('story');
  const commands = await count('story_play_command');
  assert.deepEqual(await admit(fx.runtime, over), {
    kind: 'invalid-input',
    issues: ['story.creativeSettings: above-ceiling'],
  });
  assert.equal(await count('story'), stories);
  assert.equal(await count('story_play_command'), commands);
});

test('a retry with a different intent under the same key is operation-conflict', async () => {
  const l = await launchStory(fx);
  await setAttemptStatus(fx, l.attemptId!, 'failed_known');
  const cmd = retryCommand(alice, l);
  assert.equal((await admit(fx.runtime, cmd)).kind, 'admitted');
  assert.deepEqual(
    await admit(fx.runtime, { ...cmd, terms: { other: true } } as typeof cmd),
    { kind: 'operation-conflict' },
  );
});

test('a removed participant replaying is refused before the receipt intent is read', async () => {
  const pin = await newProfile(fx.runtime, 'alice');
  const cmd = launchCommand(alice, pin);
  const l = await admitted(fx.runtime, cmd);
  await addMember(fx, l.storyId, 'bob', [true, true, true]);
  assert.deepEqual(
    await setCapabilities(fx.runtime, bob, {
      storyId: l.storyId,
      userId: 'alice',
      canAdmin: false,
      canRead: false,
      canPlay: false,
    }),
    { kind: 'updated' },
  );
  // Identical replay: not-available, not the receipt.
  assert.deepEqual(await admit(fx.runtime, cmd), { kind: 'not-available' });
  // A different intent would be operation-conflict for a current participant; the
  // refusal here proves the intent was never compared.
  const different = { ...cmd, terms: { other: 1 } } as typeof cmd;
  assert.deepEqual(await admit(fx.runtime, different), {
    kind: 'not-available',
  });
  // A retry by a stranger is refused the same way.
  assert.deepEqual(await admit(fx.runtime, retryCommand(carol, l)), {
    kind: 'not-available',
  });
});

test('a reference-free launch under REPEATABLE READ is refused and writes nothing', async () => {
  const pin = await newProfile(fx.runtime, 'alice');
  const cmd = launchCommand(alice, pin);
  const before = await count('story');
  await assert.rejects(
    fx.runtime.transaction((tx) => admitInTransaction(tx, cmd), {
      isolationLevel: 'repeatable read',
    }),
    (error: unknown) =>
      error instanceof IsolationLevelRefused &&
      error.found === 'repeatable read',
  );
  assert.equal(await count('story'), before);
  assert.equal(
    await count('story_play_command', 'command_key = $1', [cmd.commandKey]),
    0,
  );
  // Control: the same command is admitted at READ COMMITTED.
  assert.equal((await admit(fx.runtime, cmd)).kind, 'admitted');
});

test('Stories removeMember of a member who admitted succeeds and the admission remains', async () => {
  const l = await launchStory(fx);
  await addMember(fx, l.storyId, 'bob', [true, true, true]);
  // Alice admitted the launch; Bob (an admin) removes her.
  const removed = await removeMember(fx.runtime, bob, {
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
  const outcomes = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const l = await launchStory(fx, { participant: { userId: 'bob' } });
    await setAttemptStatus(fx, l.attemptId!, 'failed_known');
    const retry = admit(fx.runtime, retryCommand(bob, l));
    const mutate =
      i % 2 === 0
        ? removeMember(fx.runtime, alice, {
            storyId: l.storyId,
            userId: 'bob',
          })
        : setCapabilities(fx.runtime, alice, {
            storyId: l.storyId,
            userId: 'bob',
            canAdmin: false,
            canRead: true,
            canPlay: false,
          });
    const results = await bounded(Promise.allSettled([retry, mutate]));
    for (const r of results) {
      if (r.status === 'rejected')
        assert.fail(
          `unexpected rejection (code ${(r.reason as { code?: string }).code}): ${String(r.reason)}`,
        );
    }
    const ra = (results[0] as PromiseFulfilledResult<{ kind: string }>).value;
    assert.ok(
      ra.kind === 'admitted' || ra.kind === 'not-available',
      JSON.stringify(ra),
    );
    outcomes.add(ra.kind);
    const attempts = await count('story_play_attempt', 'admission_id = $1', [
      l.admissionId,
    ]);
    assert.equal(attempts, ra.kind === 'admitted' ? 2 : 1);
  }
  assert.ok(outcomes.size >= 1);
});

test('the fence admits the exact executor of a running attempt and refuses sealed, foreign and unstarted attempts', async () => {
  const l = await launchStory(fx);
  const identity = {
    storyId: l.storyId,
    userId: 'alice',
    attemptId: l.attemptId!,
    executorRef: 'exec-1',
  };
  const run = (id: typeof identity) =>
    fx.runtime.transaction(async (tx) => createFence(id)(tx));
  // Start pending: no executor recorded yet.
  await assert.rejects(
    run(identity),
    (e) => e instanceof Error && e.name === 'AuthorityDenied',
  );
  await recordExecutor(fx, l.attemptId!, 'exec-1');
  const grant = await run(identity);
  assert.equal(grant.attemptId, l.attemptId);
  assert.equal(grant.admissionId, l.admissionId);
  assert.equal(grant.ordinal, 1);
  // A foreign executor_ref.
  await assert.rejects(
    run({ ...identity, executorRef: 'exec-2' }),
    (e) => e instanceof Error && e.name === 'AuthorityDenied',
  );
  // A foreign story id with the right attempt.
  const other = await launchStory(fx);
  await assert.rejects(
    run({ ...identity, storyId: other.storyId }),
    (e) => e instanceof Error && e.name === 'AuthorityDenied',
  );
  // A sealed attempt.
  await setAttemptStatus(fx, l.attemptId!, 'sealed');
  await assert.rejects(
    run(identity),
    (e) => e instanceof Error && e.name === 'AuthorityDenied',
  );
  // A non-member.
  await setAttemptStatus(fx, l.attemptId!, 'running');
  await assert.rejects(
    run({ ...identity, userId: 'carol' }),
    (e) => e instanceof Error && e.name === 'AuthorityDenied',
  );
});

test('CHECK refusals by raw insert: base 0 with opening, base_kind mismatch, opening_policy on a continuation', async () => {
  const l = await launchStory(fx, { extra: { openingPolicy: 'hold' } });
  const [member] = await rows(
    'select id from story_member where story_id = $1 and user_id = $2',
    [l.storyId, 'alice'],
  );
  const insert = (v: {
    purpose: string;
    base: number;
    baseKind: string | null;
    policy?: string | null;
    chosen?: number | null;
  }) =>
    admin.query(
      `insert into story_play_admission (id, story_id, purpose, base_sequence, base_kind, opening_policy, chosen_option_ordinal, member_id, configuration_revision, intent)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 1, 'x')`,
      [
        randomUUID(),
        l.storyId,
        v.purpose,
        v.base,
        v.baseKind,
        v.policy ?? null,
        v.chosen ?? null,
        member.id,
      ],
    );
  const violates =
    (constraint: string) => (e: { code?: string; constraint?: string }) =>
      e.code === '23514' && e.constraint === constraint;
  await assert.rejects(
    insert({ purpose: 'opening', base: 0, baseKind: 'foundation' }),
    violates('story_play_admission_base_zero_check'),
  );
  await assert.rejects(
    insert({
      purpose: 'continuation',
      base: 1,
      baseKind: 'foundation',
      chosen: 0,
    }),
    violates('story_play_admission_base_kind_check'),
  );
  await assert.rejects(
    insert({
      purpose: 'continuation',
      base: 1,
      baseKind: 'passage',
      chosen: 0,
      policy: 'hold',
    }),
    violates('story_play_admission_opening_policy_check'),
  );
  const foundationId = await insertPublication(admin, {
    storyId: l.storyId,
    admissionId: l.admissionId,
    attemptId: l.attemptId,
    sequence: 1,
    kind: 'foundation',
  });
  const opening = await admit(fx.runtime, {
    kind: 'opening-start',
    actor: alice,
    commandKey: key(),
    storyId: l.storyId,
    terms: {},
    texts: {},
  });
  assert.equal(opening.kind, 'admitted');
  if (opening.kind !== 'admitted') throw new Error('unreachable');
  assert.ok(opening.attemptId);
  await insertPublication(admin, {
    storyId: l.storyId,
    admissionId: opening.admissionId,
    attemptId: opening.attemptId,
    sequence: 2,
    kind: 'passage',
    priorId: foundationId,
  });
  // Control: the same continuation without the policy is accepted.
  await insert({
    purpose: 'continuation',
    base: 2,
    baseKind: 'passage',
    chosen: 0,
  });
});
