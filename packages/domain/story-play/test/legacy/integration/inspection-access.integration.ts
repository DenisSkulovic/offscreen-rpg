// W6-10 G02, metadata portion: who may inspect, the audit rows, and the developer stream on
// real SQL. No bodies, revisions, diffs or preview delivery. Hints and (for the slow-client
// case only) preview messages come from an in-process subscriber, never Redis.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
// Flat file name on purpose: `test:integration` does not look into subfolders.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, afterEach, before, mock, test } from 'node:test';
import { AuthorityDenied } from '@offscreen/stories';
import { Client } from 'pg';
import { AuditUnavailable } from '../../../src/legacy/inspection/audit.js';
import { inspectionConfigSchema } from '../../../src/legacy/inspection/config.js';
import { designateInTransaction } from '../../../src/legacy/inspection/designation.js';
import {
  listAttemptEvents,
  readDevEvents,
} from '../../../src/legacy/inspection/events.js';
import { devChannel } from '../../../src/legacy/inspection/live/preview.js';
import {
  DEV_STREAM_LIMITS,
  openDevStream,
  type DevStream,
  type DevStreamDeps,
} from '../../../src/legacy/inspection/live/stream.js';
import { readWorkbench } from '../../../src/legacy/inspection/workbench.js';
import { hintChannel } from '../../../src/legacy/progress/hints.js';
import { createStreamLimits } from '../../../src/legacy/progress/player-stream.js';
import type { DevEvent } from '../../../src/legacy/schemas/dev-stream.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import {
  addMember,
  bounded,
  newProfile,
  newSource,
  queryRows,
  seedStory,
  waitForBlocked,
  withMigrator,
  withSuperuser,
} from '../../fixtures/rows.js';

const devA = { userId: 'dev-a' };
const devB = { userId: 'dev-b' };
const cfg = inspectionConfigSchema.parse({
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  DEV_INSPECTORS: `${devA.userId},${devB.userId}`,
});
/** Planted in columns the metadata reads must never select. */
const SECRET = 'reasoning-part-must-not-leave';

let fx: StoryPlayFixture;
/** A second connection: it sees only what has committed. */
let observer: Client;
const opened: DevStream[] = [];

before(async () => {
  fx = await provision();
  observer = new Client({ connectionString: fx.migratorUrl });
  await observer.connect();
});
afterEach(() => {
  for (const stream of opened.splice(0)) {
    stream.close();
  }
  mock.timers.reset();
});
after(async () => {
  await observer.end();
  await fx.cleanup();
});

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

async function addRows(
  story: { storyId: string; attemptId: string },
  steps: readonly [number, number],
  effects: readonly [number, number] = [1, 0],
): Promise<void> {
  await withMigrator(fx, async (c) => {
    // A step without a Usage attempt may only be this kind of failure.
    await c.query(
      `insert into story_play_step
         (attempt_id, step_id, logical_attempt_id, story_id, ordinal, turn_id, status, reason, input_manifest)
       select $1, 'step-' || n, 'logical-1', $2, n, 'turn-1', 'failed', 'wire-unstable', $5::jsonb
         from generate_series($3::int, $4::int) n`,
      [
        story.attemptId,
        story.storyId,
        ...steps,
        JSON.stringify({ reasoning: SECRET }),
      ],
    );
    await c.query(
      `insert into story_play_tool_effect
         (attempt_id, effect_key, ordinal, tool_name, tool_version, input_digest,
          effective_input_digest, status, served_observations)
       select $1, 'effect-' || n, n, 'read_file', 'v1', $4, $4, 'ok', $5::jsonb
         from generate_series($2::int, $3::int) n`,
      [
        story.attemptId,
        ...effects,
        sha('input'),
        JSON.stringify([{ text: SECRET }]),
      ],
    );
  });
}

const designate = (storyId: string, actor = devA) =>
  fx.runtime.transaction((tx) =>
    designateInTransaction(tx, cfg, actor, storyId),
  );

/** A story of `owner` with two steps and one effect on its attempt. */
async function story(owner = devA, designated = true) {
  const seeded = await seedStory(fx, { owner });
  assert.ok(seeded.attemptId);
  const made = { storyId: seeded.storyId, attemptId: seeded.attemptId };
  await addRows(made, [1, 2], [1, 1]);
  if (designated) {
    await designate(made.storyId, owner);
  }
  return made;
}

const revoke = (storyId: string) =>
  withMigrator(fx, (c) =>
    c.query(
      'update story_diagnostic_designation set revoked_at = now() where story_id = $1',
      [storyId],
    ),
  );

interface AuditRow extends Record<string, unknown> {
  actor: string;
  action: string;
  outcome: string;
  object: string | null;
}
const audits = async (storyId: string): Promise<AuditRow[]> =>
  (
    await observer.query<AuditRow>(
      `select actor_user_id as actor, action, outcome, object from story_diagnostic_access
        where story_id = $1 order by created_at, action`,
      [storyId],
    )
  ).rows;
const pageRanges = async (storyId: string) =>
  (await audits(storyId))
    .filter((row) => row.action === 'dev-stream-page')
    .map((row) => row.object);

const read = (actor: { userId: string }, storyId: string, attemptId?: string) =>
  readWorkbench(fx.runtime, cfg, actor, {
    storyId,
    attemptId,
    requestCorrelation: 'req-read',
  });
const events = (
  actor: { userId: string },
  storyId: string,
  attemptId: string,
  after?: string,
) =>
  listAttemptEvents(fx.runtime, cfg, actor, {
    storyId,
    attemptId,
    after,
    requestCorrelation: 'req-events',
  });

/** The in-process stand-in for the Redis subscribers, and a session that can be ended. */
function wiring(over: Partial<DevStreamDeps> = {}) {
  const channels = new Map<string, (message: string | null) => void>();
  const session = { current: true };
  const subscriber: DevStreamDeps['subscriber'] = {
    subscribe(channel, listener) {
      channels.set(channel, listener);
      return Promise.resolve(() => {
        channels.delete(channel);
        return Promise.resolve();
      });
    },
  };
  const deps: DevStreamDeps = {
    db: fx.runtime,
    inspection: cfg,
    subscriber,
    verifySession: () => Promise.resolve(session.current),
    readEvents: readDevEvents,
    limits: createStreamLimits(),
    ...over,
  };
  const hint = (storyId: string) =>
    channels.get(hintChannel(storyId))?.('hint');
  return { deps, channels, session, subscriber, hint };
}

async function open(
  deps: DevStreamDeps,
  storyId: string,
  lastEventId?: string,
  actor = devA,
): Promise<DevStream> {
  const stream = await openDevStream(deps, actor, storyId, lastEventId, {
    owner: 'tag-1',
    requestCorrelation: 'req-stream',
  });
  opened.push(stream);
  return stream;
}

async function take(stream: DevStream, count: number): Promise<DevEvent[]> {
  const taken: DevEvent[] = [];
  for (let i = 0; i < count; i += 1) {
    const frame = await bounded(stream.next(), 10_000);
    if (frame.done) {
      assert.fail(
        `the stream ended after ${String(i)} of ${String(count)} frames`,
      );
    }
    const value = frame.value;
    assert.ok(
      value,
      `the stream ended after ${String(i)} of ${String(count)} frames`,
    );
    taken.push(value);
  }
  return taken;
}

const ended = async (stream: DevStream) => {
  assert.deepEqual(await bounded(stream.next(), 10_000), {
    done: true,
    value: undefined,
  });
};

const label = (event: DevEvent) =>
  event.type === 'timeline' ? event.id.split(':')[1] : event.type;

/** The promise has not settled after a short while. */
async function stillPending(promise: Promise<unknown>): Promise<void> {
  const marker = Symbol('pending');
  const first = await Promise.race([
    promise,
    new Promise((resolve) => setTimeout(resolve, 200, marker)),
  ]);
  assert.equal(first, marker);
}

async function eventually(check: () => Promise<boolean> | boolean) {
  for (let i = 0; i < 400; i += 1) {
    if (await check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail('the condition never held');
}

// ---------- Authority ----------

/** Every metadata read and the stream refuse `actor` the same way, disclosing nothing. */
async function concealedFrom(
  actor: { userId: string },
  target: { storyId: string; attemptId: string },
) {
  assert.deepEqual(await read(actor, target.storyId), { kind: 'not-found' });
  assert.deepEqual(await read(actor, target.storyId, target.attemptId), {
    kind: 'not-found',
  });
  assert.deepEqual(await events(actor, target.storyId, target.attemptId), {
    kind: 'not-found',
  });
  const w = wiring();
  await assert.rejects(
    open(w.deps, target.storyId, undefined, actor),
    AuthorityDenied,
  );
  assert.equal(w.channels.size, 0);
}

const outcomesOf = async (storyId: string, actor: { userId: string }) => [
  ...new Set(
    (await audits(storyId))
      .filter((row) => row.actor === actor.userId)
      .map((row) => row.outcome),
  ),
];

test('an owner without a designation is concealed, even when allowlisted', async () => {
  const target = await story(devA, false);
  await concealedFrom(devA, target);
  assert.deepEqual(await outcomesOf(target.storyId, devA), ['denied']);
});

test('a second developer is concealed, as a stranger and as a reading member', async () => {
  const target = await story();
  await concealedFrom(devB, target);
  await addMember(fx, target.storyId, devB.userId);
  await concealedFrom(devB, target);
  assert.deepEqual(await outcomesOf(target.storyId, devB), ['denied']);
  assert.equal((await read(devA, target.storyId)).kind, 'ok');
});

test('an expired designation, lost read access or no deployment gate conceals', async () => {
  const expired = await story();
  await withMigrator(fx, (c) =>
    c.query(
      `update story_diagnostic_designation set expires_at = clock_timestamp() where story_id = $1`,
      [expired.storyId],
    ),
  );
  await concealedFrom(devA, expired);

  const unreadable = await story();
  await withMigrator(fx, (c) =>
    c.query(
      'update story_member set can_read = false where story_id = $1 and user_id = $2',
      [unreadable.storyId, devA.userId],
    ),
  );
  await concealedFrom(devA, unreadable);

  const designated = await story();
  const unset = inspectionConfigSchema.parse({});
  assert.deepEqual(
    await readWorkbench(fx.runtime, unset, devA, {
      storyId: designated.storyId,
      requestCorrelation: 'req-unset',
    }),
    { kind: 'not-found' },
  );
  await assert.rejects(
    open(wiring({ inspection: unset }).deps, designated.storyId),
    AuthorityDenied,
  );
});

test('an attempt of another story is concealed, foreign or the same developer own', async () => {
  const mine = await story();
  for (const other of [await story(devB), await story(devA)]) {
    assert.deepEqual(await read(devA, mine.storyId, other.attemptId), {
      kind: 'not-found',
    });
    assert.deepEqual(await events(devA, mine.storyId, other.attemptId), {
      kind: 'not-found',
    });
  }
  assert.deepEqual(await read(devA, mine.storyId, randomUUID()), {
    kind: 'not-found',
  });
});

// ---------- Audit of the metadata reads ----------

test('each metadata read writes one audit row and selects no body column', async () => {
  const target = await story();
  const manifest = await read(devA, target.storyId);
  const listing = await events(devA, target.storyId, target.attemptId);
  assert.equal(manifest.kind, 'ok');
  assert.ok(listing.kind === 'ok');
  assert.equal(listing.steps.length, 2);
  assert.equal(listing.effects.length, 1);
  assert.ok(!JSON.stringify([manifest, listing]).includes(SECRET));
  assert.deepEqual(
    (await audits(target.storyId)).map((row) => [row.action, row.outcome]),
    [
      ['workbench-manifest', 'ok'],
      ['attempt-events', 'ok'],
    ],
  );
});

test('the manifest pins the admission configuration, not a later one, and leaks no content', async () => {
  const target = await story();
  const forbiddenDirection = 'direction-must-not-leave';
  await withMigrator(fx, (c) =>
    c.query(
      `insert into story_configuration
         (story_id, revision, profile_id, profile_revision_id, direction,
          creative_settings, settings_schema_version)
       select story_id, 2, profile_id, profile_revision_id, $2,
              creative_settings, settings_schema_version
         from story_configuration where story_id = $1 and revision = 1`,
      [target.storyId, `"${forbiddenDirection}"`],
    ),
  );
  const manifest = await read(devA, target.storyId);
  if (manifest.kind !== 'ok') {
    assert.fail('expected workbench manifest');
  }
  const { context } = manifest.workbench;
  if (context.state !== 'available') {
    assert.fail('expected available workbench context');
  }
  // The admission was made on revision 1; revision 2 exists but is not shown.
  assert.equal(context.configurationRevision, 1);
  assert.equal(context.profile.name, 'Dry wit');
  assert.deepEqual(context.skills, []);
  assert.equal(context.skillsTruncated, false);
  assert.deepEqual(context.references, []);
  const seen = JSON.stringify([
    manifest,
    await observer.query('select * from story_diagnostic_access'),
  ]);
  for (const hidden of [forbiddenDirection, SECRET, 'Narrate plainly.']) {
    assert.ok(!seen.includes(hidden), hidden);
  }
  assert.deepEqual(
    (await audits(target.storyId)).map((row) => [row.action, row.outcome]),
    [['workbench-manifest', 'ok']],
  );
  // A foreign or undesignated developer still gets no context.
  assert.deepEqual(await read(devB, target.storyId), { kind: 'not-found' });
});

test('the manifest lists the pinned skills in id order and the pinned reference editions on real rows', async () => {
  const owner = devA;
  const pin = await newProfile(fx.runtime, owner.userId);
  const sources = [
    await newSource(fx.runtime, owner.userId),
    await newSource(fx.runtime, owner.userId),
  ];
  const suffix = randomUUID().slice(0, 8);
  await withMigrator(fx, async (c) => {
    await c.query(
      `insert into skill_version (id, name, version, digest, tree)
       select gen_random_uuid(), 'skill-' || n || '-' || $1, 1,
              encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), '{}'::jsonb
         from generate_series(1, 3) n`,
      [suffix],
    );
    await c.query(
      `insert into storyteller_profile_revision_skill (profile_revision_id, skill_version_id)
       select $1, id from skill_version where name like '%-' || $2`,
      [pin.revisionId, suffix],
    );
  });
  const seeded = await seedStory(fx, {
    owner,
    pin,
    references: sources,
  });
  await designate(seeded.storyId, owner);
  // A later revision that pins nothing must not replace the admitted one.
  await withMigrator(fx, (c) =>
    c.query(
      `insert into story_configuration
         (story_id, revision, profile_id, profile_revision_id, direction,
          creative_settings, settings_schema_version)
       select story_id, 2, profile_id, profile_revision_id, '"later"',
              creative_settings, settings_schema_version
         from story_configuration where story_id = $1 and revision = 1`,
      [seeded.storyId],
    ),
  );
  const manifest = await read(owner, seeded.storyId);
  if (manifest.kind !== 'ok') {
    assert.fail('expected workbench manifest');
  }
  const { context } = manifest.workbench;
  if (context.state !== 'available') {
    assert.fail('expected available workbench context');
  }
  interface SkillTruthRow extends Record<string, unknown> {
    id: string;
    name: string;
    version: number;
  }
  interface ReferenceTruthRow extends Record<string, unknown> {
    alias: string;
    collection_id: string;
    edition: number;
  }
  const skillTruth = await queryRows<SkillTruthRow>(
    observer,
    `select s.id, s.name, s.version from storyteller_profile_revision_skill l
       join skill_version s on s.id = l.skill_version_id
      where l.profile_revision_id = $1 order by s.id`,
    [pin.revisionId],
  );
  assert.equal(skillTruth.length, 3);
  assert.deepEqual(
    context.skills,
    skillTruth.map((row) => ({
      skillVersionId: row.id,
      name: row.name,
      version: row.version,
    })),
  );
  assert.equal(context.skillsTruncated, false);
  const refTruth = await queryRows<ReferenceTruthRow>(
    observer,
    `select alias, collection_id, edition from story_configuration_reference
      where story_id = $1 and configuration_revision = 1 order by alias`,
    [seeded.storyId],
  );
  assert.equal(refTruth.length, 2);
  assert.deepEqual(
    context.references,
    refTruth.map((row) => ({
      alias: row.alias,
      collectionId: row.collection_id,
      edition: row.edition,
    })),
  );
  assert.equal(context.configurationRevision, 1);
});

test('more than 100 pinned skills show the first 100 and say so', async () => {
  const pin = await newProfile(fx.runtime, devA.userId);
  const suffix = randomUUID().slice(0, 8);
  await withMigrator(fx, async (c) => {
    await c.query(
      `insert into skill_version (id, name, version, digest, tree)
       select gen_random_uuid(), 'many-' || n || '-' || $1, 1,
              encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), '{}'::jsonb
         from generate_series(1, 101) n`,
      [suffix],
    );
    await c.query(
      `insert into storyteller_profile_revision_skill (profile_revision_id, skill_version_id)
       select $1, id from skill_version where name like '%-' || $2`,
      [pin.revisionId, suffix],
    );
  });
  const seeded = await seedStory(fx, { owner: devA, pin });
  await designate(seeded.storyId);
  const manifest = await read(devA, seeded.storyId);
  if (manifest.kind !== 'ok') {
    assert.fail('expected workbench manifest');
  }
  const { context } = manifest.workbench;
  if (context.state !== 'available') {
    assert.fail('context unavailable');
  }
  // The first 100 by skill version id, not just any 100.
  const truth = await queryRows<{ id: string }>(
    observer,
    `select s.id from storyteller_profile_revision_skill l
         join skill_version s on s.id = l.skill_version_id
        where l.profile_revision_id = $1 order by s.id limit 100`,
    [pin.revisionId],
  );
  assert.equal(truth.length, 100);
  assert.deepEqual(
    context.skills.map((skill) => skill.skillVersionId),
    truth.map((row) => row.id),
  );
  assert.equal(context.skillsTruncated, true);
});

test('a pinned profile revision that is missing is corrupt coverage, not an empty context', async () => {
  const target = await story();
  // Fixture-only corruption as a superuser, with foreign keys switched off for this session.
  await withSuperuser(fx, async (admin) => {
    await admin.query("set session_replication_role = 'replica'");
    const gone = await admin.query(
      `delete from storyteller_profile_revision
        where id = (select profile_revision_id from story_configuration where story_id = $1)`,
      [target.storyId],
    );
    assert.equal(gone.rowCount, 1);
  });
  const manifest = await read(devA, target.storyId);
  if (manifest.kind !== 'ok') {
    assert.fail('expected workbench manifest');
  }
  assert.deepEqual(manifest.workbench.context, {
    state: 'unavailable',
    coverage: 'corrupt',
  });
});

/** Runs `body` while the runtime role cannot insert audit rows. */
async function withoutAuditInsert(body: () => Promise<void>) {
  await observer.query(
    'revoke insert on story_diagnostic_access from game_runtime',
  );
  try {
    await body();
  } finally {
    await observer.query(
      'grant insert on story_diagnostic_access to game_runtime',
    );
  }
}

/** Runs `body` while every audit insert fails at COMMIT (`raise`) or waits there (`wait`). */
async function atAuditCommit(
  mode: 'raise' | 'wait',
  body: (release: () => Promise<void>) => Promise<void>,
) {
  await withSuperuser(fx, async (admin) => {
    const action =
      mode === 'raise'
        ? `raise exception 'audit commit refused';`
        : 'perform pg_advisory_xact_lock_shared(6100);';
    await admin.query(
      `create function public.audit_gate() returns trigger language plpgsql as
         $$ begin ${action} return null; end $$`,
    );
    await admin.query(
      `create constraint trigger audit_gate after insert on story_diagnostic_access
         deferrable initially deferred for each row execute function public.audit_gate()`,
    );
    await admin.query('select pg_advisory_lock(6100)');
    const release = async () => {
      await admin.query('select pg_advisory_unlock_all()');
    };
    try {
      await body(release);
    } finally {
      await release();
      await admin.query('drop trigger audit_gate on story_diagnostic_access');
      await admin.query('drop function public.audit_gate()');
    }
  });
}

test('a metadata read discloses nothing when its audit row cannot be written', async () => {
  const target = await story();
  await withoutAuditInsert(async () => {
    await assert.rejects(read(devA, target.storyId), AuditUnavailable);
    await assert.rejects(
      events(devA, target.storyId, target.attemptId),
      AuditUnavailable,
    );
  });
  await atAuditCommit('raise', async () => {
    await assert.rejects(read(devA, target.storyId));
    await assert.rejects(events(devA, target.storyId, target.attemptId));
  });
  assert.deepEqual(await audits(target.storyId), []);
});

// ---------- The developer stream ----------

test('the first page is not available until its audit row has committed', async () => {
  const target = await story();
  const w = wiring();
  let stream!: Promise<DevStream>;
  await atAuditCommit('wait', async (release) => {
    stream = open(w.deps, target.storyId);
    await waitForBlocked(fx, 1);
    await stillPending(stream);
    assert.deepEqual(await audits(target.storyId), []);
    await release();
    await bounded(stream, 10_000);
  });
  assert.deepEqual(await pageRanges(target.storyId), ['0.0-2.1']);
  assert.deepEqual((await take(await stream, 6)).map(label), [
    'ready',
    'preview-unavailable',
    'snapshot',
    '1.0',
    '2.0',
    '2.1',
  ]);
});

test('a later page is not available until its own audit row has committed', async () => {
  const target = await story();
  await addRows(target, [3, 150]);
  const stream = await open(wiring().deps, target.storyId);
  const first = await take(stream, 103);
  const lastFirstPage = first.at(-1);
  assert.ok(lastFirstPage);
  assert.equal(label(lastFirstPage), '100.0');
  await atAuditCommit('wait', async (release) => {
    const next = stream.next();
    await waitForBlocked(fx, 1);
    await stillPending(next);
    assert.deepEqual(await pageRanges(target.storyId), ['0.0-100.0']);
    await release();
    const frame = await bounded(next, 10_000);
    if (frame.done) {
      assert.fail('expected another stream frame');
    }
    const value = frame.value;
    assert.ok(value);
    assert.equal(label(value), '101.0');
    assert.deepEqual(await pageRanges(target.storyId), [
      '0.0-100.0',
      '100.0-150.1',
    ]);
  });
});

test('an audit failure yields no first page', async () => {
  const target = await story();
  const w = wiring();
  await withoutAuditInsert(async () => {
    await assert.rejects(open(w.deps, target.storyId), AuditUnavailable);
  });
  await atAuditCommit('raise', async () => {
    await assert.rejects(open(w.deps, target.storyId));
  });
  assert.equal(w.channels.size, 0);
  assert.deepEqual(await audits(target.storyId), []);
});

test('an audit failure on a later page closes the stream with none of its rows', async () => {
  for (const failing of [
    withoutAuditInsert,
    (body: () => Promise<void>) => atAuditCommit('raise', body),
  ]) {
    const target = await story();
    const w = wiring();
    const stream = await open(w.deps, target.storyId);
    await take(stream, 6);
    await addRows(target, [3, 4]);
    await failing(async () => {
      w.hint(target.storyId);
      await ended(stream);
    });
    assert.deepEqual(await pageRanges(target.storyId), ['0.0-2.1']);
    assert.equal(w.channels.size, 0);
  }
});

for (const [what, end] of [
  [
    'a revoked designation',
    async (_w: ReturnType<typeof wiring>, storyId: string) => {
      await revoke(storyId);
    },
  ],
  [
    'a refused session',
    (w: ReturnType<typeof wiring>) => {
      w.session.current = false;
    },
  ],
] as const) {
  test(`${what} between queued frames closes the stream with nothing further`, async () => {
    const target = await story();
    const w = wiring();
    const stream = await open(w.deps, target.storyId);
    const fourthPage = (await take(stream, 4)).at(-1);
    assert.ok(fourthPage);
    assert.equal(label(fourthPage), '1.0');
    await end(w, target.storyId);
    await ended(stream);
    await ended(stream);
    assert.equal(w.channels.size, 0);
  });
}

test('Last-Event-ID replays only the rows after it, without a snapshot', async () => {
  const target = await story();
  await addRows(target, [3, 4], [2, 2]);
  const stream = await open(
    wiring().deps,
    target.storyId,
    `${target.attemptId}:2.1`,
  );
  const frames = await take(stream, 5);
  assert.deepEqual(frames.map(label), [
    'ready',
    'preview-unavailable',
    '3.1',
    '4.1',
    '4.2',
  ]);
  assert.ok(!JSON.stringify(frames).includes(SECRET));
  assert.deepEqual(await pageRanges(target.storyId), ['2.1-4.2']);
});

test('a malformed, foreign or ahead cursor resets to a snapshot of this story only', async () => {
  const target = await story();
  const foreign = await story(devB);
  for (const cursor of [
    'not-a-cursor',
    `${foreign.attemptId}:1.0`,
    `${randomUUID()}:1.0`,
    `${target.attemptId}:99.0`,
    `${target.attemptId}:0.99`,
  ]) {
    const stream = await open(wiring().deps, target.storyId, cursor);
    const frames = await take(stream, 6);
    assert.deepEqual(
      frames.map(label),
      ['ready', 'preview-unavailable', 'snapshot', '1.0', '2.0', '2.1'],
      cursor,
    );
    assert.deepEqual(frames[2], {
      type: 'snapshot',
      attemptId: target.attemptId,
    });
    assert.ok(!JSON.stringify(frames).includes(foreign.attemptId), cursor);
    stream.close();
  }
});

test('a heartbeat carries no position and the next page starts where the rows ended', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  const target = await story();
  const w = wiring();
  const stream = await open(w.deps, target.storyId);
  await take(stream, 6);
  mock.timers.tick(DEV_STREAM_LIMITS.heartbeatMs);
  assert.deepEqual(await take(stream, 1), [{ type: 'heartbeat' }]);
  const next = stream.next();
  await eventually(async () => (await pageRanges(target.storyId)).length === 2);
  assert.deepEqual(await pageRanges(target.storyId), ['0.0-2.1', '2.1-2.1']);
  await stillPending(next);
  await addRows(target, [3, 3]);
  w.hint(target.storyId);
  const frame = await bounded(next, 10_000);
  if (frame.done) {
    assert.fail('expected stream frame after hint');
  }
  const value = frame.value;
  assert.ok(value);
  assert.equal(label(value), '3.1');
});

test('the heartbeat closes a client that stopped reading once its authority is gone', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  const target = await story();
  const w = wiring();
  const stream = await open(w.deps, target.storyId);
  // Unread hints cause no reads, so nothing piles up for a client that does not read.
  for (let i = 0; i < 500; i += 1) {
    w.hint(target.storyId);
  }
  assert.deepEqual(await pageRanges(target.storyId), ['0.0-2.1']);
  await revoke(target.storyId);
  mock.timers.tick(DEV_STREAM_LIMITS.heartbeatMs);
  await eventually(() => w.channels.size === 0);
  await ended(stream);
});

test('a client too slow for its queue is closed, and nothing queued is delivered', async () => {
  const target = await story();
  const w = wiring();
  const stream = await open(
    { ...w.deps, previewSubscriber: w.subscriber },
    target.storyId,
  );
  const preview = w.channels.get(devChannel(target.storyId));
  assert.ok(preview);
  // Non-consecutive sequence numbers do not coalesce.
  for (let i = 0; i <= DEV_STREAM_LIMITS.queuedBatches; i += 1) {
    preview(
      JSON.stringify({
        attemptId: target.attemptId,
        stepId: 'step-1',
        seq: i * 2,
        text: 'x',
      }),
    );
  }
  assert.equal(w.channels.size, 0);
  await ended(stream);
  assert.deepEqual(
    (await audits(target.storyId)).map((row) => row.action).sort(),
    ['dev-stream-open', 'dev-stream-page'],
  );
});
