import type {
  Disclosure,
  Invocation,
  Observation,
} from '../../src/legacy/writing/tool-effects/records.js';
// Reusable row helpers for the Story Play native suites. Stories are created through the real
// Stories operation; the Story Play rows are then seeded directly (`seed*`): no quote, money,
// command receipt or eligibility check. A test of a command itself uses the funded operations
// through `integration/launch-admission.harness.ts`.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { WorkspaceFilesystem } from '@mastra/core/workspace';
import { Client } from 'pg';
import {
  applyBatch,
  createCollection,
  readDocument,
} from '@offscreen/document-collections';
import {
  createStoryInTransaction,
  readCaptureForAdmission,
  requireCurrentParticipant,
} from '@offscreen/stories';
import { createProfile } from '@offscreen/storyteller';
import {
  continuationAfter,
  openingAfter,
  persistAdmission,
} from '../../src/legacy/commands/records.js';
import { readHead } from '../../src/legacy/commands/eligibility.js';
import { canonicalIntentJson } from '../../src/legacy/commands/intent.js';
import {
  createFence,
  type FenceIdentity,
} from '../../src/legacy/writing/attempts/fence.js';
import { createReadFence } from '../../src/legacy/writing/attempts/read-fence.js';
import type { Selection } from '../../src/legacy/workspace/capture.js';
import { discardChange } from '../../src/legacy/workspace/discard.js';
import { workingFilesystem } from '../../src/legacy/workspace/filesystem.js';
import type { WorkingArea } from '../../src/legacy/workspace/views.js';
import type { Database, Db, Tx } from '@offscreen/db';
import {
  grepSnapshot,
  workingGrepMount,
  type GrepHost,
  type GrepOutput,
} from '../../src/legacy/writing/retrieval/grep.js';
import type { StoryPlayFixture } from './postgres.js';

let n = 0;
export const key = () =>
  `key-${String(++n)}-${Math.random().toString(16).slice(2, 8)}`;

/** Disposable-cluster admin URL; throws if missing. */
export function testAdminUrl(): URL {
  const raw = process.env.DB_TEST_ADMIN_URL;
  assert.ok(raw, 'DB_TEST_ADMIN_URL is required (disposable instance only)');
  return new URL(raw);
}

export async function queryRows<T extends Record<string, unknown>>(
  client: Client,
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  return (await client.query<T>(text, params)).rows;
}

export async function queryOne<T extends Record<string, unknown>>(
  client: Client,
  text: string,
  params: unknown[] = [],
): Promise<T> {
  const row = (await queryRows<T>(client, text, params))[0];
  assert.ok(row, `expected one row: ${text}`);
  return row;
}

/** First element of a non-empty row list from a test query or helper. */
export function headRow<T>(rows: readonly T[], label: string): T {
  const row = rows[0];
  assert.ok(row, label);
  return row;
}

export const alice = { userId: 'alice' };
export const bob = { userId: 'bob' };
export const carol = { userId: 'carol' };

export interface Pin {
  profileId: string;
  revisionId: string;
}

export async function newProfile(db: Db, owner: string): Promise<Pin> {
  const r = await createProfile(db, {
    actorId: owner,
    requestKey: key(),
    content: {
      name: 'Dry wit',
      description: 'A test profile',
      body: 'Narrate plainly.',
      presentation: {},
      skillVersionIds: [],
    },
  });
  assert.equal(r.status, 'applied', JSON.stringify(r));
  assert.ok(r.revisionId);
  return { profileId: r.profileId, revisionId: r.revisionId };
}

/** A source collection a story may reference at edition 0. */
export async function newSource(
  db: Db,
  owner: string,
): Promise<{ collectionId: string; edition: number }> {
  const r = await createCollection(
    db,
    { userId: owner },
    { operationId: randomUUID(), title: 'Lore' },
  );
  assert.equal(r.kind, 'created');
  return { collectionId: r.collectionId, edition: 0 };
}

const everywhere = {
  characters: 'broad',
  places: 'broad',
  groups: 'broad',
  worldElements: 'broad',
  history: 'broad',
} as const;
/** The custom-world default (OD-W6-8a), stated explicitly. */
const creativeSettings = {
  overrides: {},
  invention: everywhere,
  inventionPreset: 'open-world',
  inventionCeiling: everywhere,
} as const;

/** The Stories creation input without its operation id. */
export const storyInput = (pin: Pin, title = 'A story') => ({
  title,
  profilePin: pin,
  direction: 'Begin at dawn.',
  references: [],
  creativeSettings,
});

/** The intent of a seeded admission: it stands for no command and has no receipt. */
const SEEDED_INTENT = canonicalIntentJson({ v: 1, kind: 'fixture' });

export interface SeededAdmission {
  readonly storyId: string;
  readonly admissionId: string;
  /** Null exactly for a prepared-opening admission. */
  readonly attemptId: string | null;
}

export interface SeededStory extends SeededAdmission {
  readonly owner: { userId: string };
  /** Present when a second participant was added. */
  readonly participant?: { userId: string };
}

/** A `running` attempt with no executor and no money, inserted by the migrator. */
export async function insertAttempt(
  c: Client,
  admissionId: string,
  ordinal = 1,
): Promise<string> {
  const id = randomUUID();
  await c.query(
    `insert into story_play_attempt (id, admission_id, ordinal, status) values ($1, $2, $3, 'running')`,
    [id, admissionId, ordinal],
  );
  return id;
}

/**
 * A new story with its first admission (initialization unless `purpose` says prepared) and,
 * for a generated one, its attempt; optionally adds a participant.
 */
export async function seedStory(
  fx: StoryPlayFixture,
  options: {
    owner?: { userId: string };
    participant?: { userId: string; caps?: [boolean, boolean, boolean] };
    purpose?: 'initialization' | 'prepared-opening';
    openingPolicy?: 'continue' | 'hold';
    pin?: Pin;
    references?: readonly { collectionId: string; edition: number }[];
  } = {},
): Promise<SeededStory> {
  const owner = options.owner ?? alice;
  const purpose = options.purpose ?? 'initialization';
  const pin = options.pin ?? (await newProfile(fx.runtime, owner.userId));
  const { storyId, admissionId } = await fx.runtime.transaction(async (tx) => {
    const created = await createStoryInTransaction(tx, owner, {
      ...storyInput(pin),
      references: options.references ?? [],
      operationId: key(),
    });
    assert.equal(created.kind, 'created', JSON.stringify(created));
    const { storyId } = created;
    const { memberId } = await requireCurrentParticipant(tx, {
      storyId,
      userId: owner.userId,
      capability: 'play',
    });
    const { configurationRevision } = await readCaptureForAdmission(
      tx,
      storyId,
    );
    const admissionId = await persistAdmission(tx, {
      storyId,
      admission:
        purpose === 'prepared-opening'
          ? { purpose }
          : { purpose, openingPolicy: options.openingPolicy ?? 'continue' },
      memberId,
      configurationRevision,
      intent: SEEDED_INTENT,
      executionMode: 'scripted',
    });
    return { storyId, admissionId };
  });
  const attemptId =
    purpose === 'prepared-opening'
      ? null
      : await withMigrator(fx, (c) => insertAttempt(c, admissionId));
  if (options.participant) {
    await addMember(
      fx,
      storyId,
      options.participant.userId,
      options.participant.caps,
    );
  }
  return {
    storyId,
    admissionId,
    attemptId,
    owner,
    ...(options.participant && {
      participant: { userId: options.participant.userId },
    }),
  };
}

/**
 * The admission after the story's head, with its attempt: an opening, or with `optionOrdinal`
 * a continuation. The head must already be published.
 */
export async function seedNextAdmission(
  fx: StoryPlayFixture,
  storyId: string,
  optionOrdinal?: number,
  owner: { userId: string } = alice,
): Promise<SeededAdmission & { readonly attemptId: string }> {
  const admissionId = await fx.runtime.transaction(async (tx) => {
    const head = await readHead(tx, storyId);
    assert.ok(head, 'a published head is required');
    const { memberId } = await requireCurrentParticipant(tx, {
      storyId,
      userId: owner.userId,
      capability: 'play',
    });
    const { configurationRevision } = await readCaptureForAdmission(
      tx,
      storyId,
    );
    return persistAdmission(tx, {
      storyId,
      admission:
        optionOrdinal === undefined
          ? openingAfter(head)
          : continuationAfter(head, optionOrdinal),
      memberId,
      configurationRevision,
      intent: SEEDED_INTENT,
    });
  });
  const attemptId = await withMigrator(fx, (c) =>
    insertAttempt(c, admissionId),
  );
  return { storyId, admissionId, attemptId };
}

/**
 * `eraseContent` marks every running attempt, which then may not read or write. This lifts the
 * mark so a test can reach erased content the way an attempt admitted afterwards would.
 */
export async function clearErasureMarker(
  fx: StoryPlayFixture,
  attemptId: string,
) {
  await withMigrator(fx, (c) =>
    c.query(
      'update story_play_attempt set erasure_pending_at = null where id = $1',
      [attemptId],
    ),
  );
}

/** Stories has no add-member operation yet: the migrator connection inserts the member row. */
export async function addMember(
  fx: StoryPlayFixture,
  storyId: string,
  userId: string,
  caps: [boolean, boolean, boolean] = [false, true, true],
): Promise<void> {
  await withMigrator(fx, (c) =>
    c.query(
      'insert into story_member (id, story_id, user_id, can_admin, can_read, can_play) values ($1, $2, $3, $4, $5, $6)',
      [randomUUID(), storyId, userId, ...caps],
    ),
  );
}

/** No source function records the executor yet (start belongs to a later Change): migrator setup step. */
export async function recordExecutor(
  fx: StoryPlayFixture,
  attemptId: string,
  executorRef: string,
): Promise<void> {
  await withMigrator(fx, (c) =>
    c.query('update story_play_attempt set executor_ref = $2 where id = $1', [
      attemptId,
      executorRef,
    ]),
  );
}

/** Sets an attempt's status through the migrator connection (known failure, sealed, ...). */
export async function setAttemptStatus(
  fx: StoryPlayFixture,
  attemptId: string,
  status: string,
): Promise<void> {
  await withMigrator(fx, (c) =>
    c.query('update story_play_attempt set status = $2 where id = $1', [
      attemptId,
      status,
    ]),
  );
}

export async function withMigrator<T>(
  fx: StoryPlayFixture,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ connectionString: fx.migratorUrl });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// ---------------------------------------------------------------------------------------
// Working custody and content fixtures (WVW-07 T06c).
// ---------------------------------------------------------------------------------------

export const sha256 = (text: string): string =>
  createHash('sha256').update(text).digest('hex');

let effects = 0;

export interface Mount {
  readonly fs: WorkspaceFilesystem;
  /** `discardChange` over the same fence and invocation. */
  discard(selection: Selection): Promise<void>;
  readonly invocation: Invocation;
  readonly observed: Observation[];
}

export interface BaseCollection {
  readonly collectionId: string;
  readonly edition: number;
  /** Base documents by path: the identity and the body digest at `edition`. */
  readonly documents: ReadonlyMap<
    string,
    { documentId: string; digest: string; body: string }
  >;
}

/** A source collection at edition >= 1 holding the given documents (path to body). */
export async function newBaseCollection(
  db: Db,
  owner: string,
  bodies: Readonly<Record<string, string>>,
): Promise<BaseCollection> {
  const created = await createCollection(
    db,
    { userId: owner },
    { operationId: randomUUID(), title: 'Base' },
  );
  assert.equal(created.kind, 'created');
  const paths = Object.keys(bodies);
  if (paths.length === 0) {
    return {
      collectionId: created.collectionId,
      edition: 0,
      documents: new Map(),
    };
  }
  const result = await applyBatch(
    db,
    { userId: owner },
    {
      collectionId: created.collectionId,
      operationId: randomUUID(),
      baseEdition: 0,
      changes: paths.map((path) => {
        const body = bodies[path];
        assert.ok(body !== undefined, `missing body for ${path}`);
        return {
          kind: 'create' as const,
          path,
          title: path,
          mediaType: 'text/markdown',
          body,
        };
      }),
    },
  );
  assert.equal(result.kind, 'committed', JSON.stringify(result));
  const documents = new Map<
    string,
    { documentId: string; digest: string; body: string }
  >();
  for (const c of result.changed) {
    const body = bodies[c.path];
    assert.ok(body !== undefined, `missing body for ${c.path}`);
    documents.set(c.path, {
      documentId: c.documentId,
      digest: sha256(body),
      body,
    });
  }
  return {
    collectionId: created.collectionId,
    edition: result.edition,
    documents,
  };
}

export interface WorkingHarness {
  readonly fx: StoryPlayFixture;
  readonly storyId: string;
  readonly admissionId: string;
  readonly attemptId: string;
  readonly executorRef: string;
  readonly setId: string;
  readonly owner: { userId: string };
  readonly base: BaseCollection;
  /** A filesystem mount over the set; each call is a distinct tool invocation unless a key is given. */
  mount(
    area?: WorkingArea,
    options?: { effectKey?: string; intent?: string },
  ): Mount;
  /** The same set seen through another actor or attempt identity (fence variants). */
  mountWith(
    identity: Partial<FenceIdentity>,
    area?: WorkingArea,
    options?: { effectKey?: string; intent?: string },
  ): Mount;
}

/**
 * A seeded story with a running, executor-bound attempt and one open working set over a
 * base collection (`base` path to body; none means an empty source). The base reader is
 * the Collections read API; nothing is hand-decoded.
 */
export async function openWorking(
  fx: StoryPlayFixture,
  options: {
    owner?: { userId: string };
    participant?: { userId: string; caps?: [boolean, boolean, boolean] };
    base?: Readonly<Record<string, string>>;
    story?: SeededStory;
    attemptId?: string;
  } = {},
): Promise<WorkingHarness> {
  const owner = options.owner ?? alice;
  const story =
    options.story ??
    (await seedStory(fx, {
      owner,
      ...(options.participant && { participant: options.participant }),
    }));
  const attemptId = options.attemptId ?? story.attemptId;
  assert.ok(attemptId, 'attempt required');
  const base = await newBaseCollection(
    fx.runtime,
    owner.userId,
    options.base ?? {},
  );
  const executorRef = `exec-${randomUUID()}`;
  await recordExecutor(fx, attemptId, executorRef);
  const setId = randomUUID();
  await withMigrator(fx, (c) =>
    c.query(
      'insert into working_set (id, attempt_id, collection_id, base_edition) values ($1, $2, $3, $4)',
      [setId, attemptId, base.collectionId, base.edition],
    ),
  );
  const byDigest = new Map(
    [...base.documents.values()].map((d) => [d.digest, d.documentId]),
  );
  const readBase = async (tx: Tx, digest: string): Promise<string> => {
    const documentId = byDigest.get(digest);
    if (documentId === undefined) {
      throw new Error(`no base document ${digest}`);
    }
    const r = await readDocument(tx, owner, {
      ref: { collectionId: base.collectionId, edition: base.edition },
      documentId,
    });
    assert.equal(r.kind, 'ok');
    return r.text;
  };
  const identity: FenceIdentity = {
    storyId: story.storyId,
    userId: owner.userId,
    attemptId,
    executorRef,
  };
  const mountWith = (
    override: Partial<FenceIdentity>,
    area: WorkingArea = 'candidate',
    o: { effectKey?: string; intent?: string } = {},
  ): Mount => {
    const id = { ...identity, ...override };
    effects += 1;
    const effectKey = o.effectKey ?? `effect-${String(effects)}`;
    const observed: Observation[] = [];
    const invocation: Invocation = {
      effectKey,
      intentSha256: sha256(o.intent ?? `intent:${effectKey}`),
      toolName: 'write_file',
      toolVersion: '1',
      observe: (x) => observed.push(x),
    };
    const fence = createFence(id);
    return {
      invocation,
      observed,
      discard: (selection) =>
        discardChange(
          {
            db: fx.runtime,
            storyId: story.storyId,
            setId,
            area,
            fence,
            invocation,
          },
          selection,
        ),
      fs: workingFilesystem({
        db: fx.runtime,
        storyId: story.storyId,
        setId,
        area,
        fence,
        readFence: createReadFence(id),
        invocation,
        readBase,
      }),
    };
  };
  return {
    fx,
    storyId: story.storyId,
    admissionId: story.admissionId,
    attemptId,
    executorRef,
    setId,
    owner,
    base,
    mount: (area, o) => mountWith({}, area, o),
    mountWith,
  };
}

/** A superuser connection to the fixture database, for corruption and missing-row setup only. */
export async function withSuperuser<T>(
  fx: StoryPlayFixture,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const admin = testAdminUrl();
  const url = new URL(fx.migratorUrl);
  admin.pathname = url.pathname;
  const client = new Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Polls pg_stat_activity until `count` backends of the fixture database wait on a lock (a condition wait, not a sleep for ordering). */
export async function waitForBlocked(
  fx: StoryPlayFixture,
  count: number,
  timeoutMs = 20000,
): Promise<void> {
  // pg_stat_activity hides other roles' sessions from a non-superuser observer.
  return withSuperuser(fx, (observer) =>
    pollBlocked(observer, count, timeoutMs),
  );
}

async function pollBlocked(
  observer: Client,
  count: number,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const row = await queryOne<{ n: number }>(
      observer,
      `select count(*)::int as n from pg_stat_activity
       where datname = current_database() and wait_event_type = 'Lock'`,
    );
    if (row.n >= count) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `timed out waiting for ${String(count)} blocked backends`,
      );
    }
    await new Promise((r) => setTimeout(r, 15));
  }
}

/** Rejects when `p` does not settle in time (a deadlock guard). */
export async function bounded<T>(p: Promise<T>, ms = 30000): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`timed out after ${String(ms)} ms (deadlock?)`));
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------------------
// Erasure proof helpers (WVW-07 T06d).
// ---------------------------------------------------------------------------------------

/** Advisory content-scope lock requests of one story, as seen by a superuser observer. */
export interface ScopeLockState {
  readonly sharedGranted: number;
  readonly exclusiveGranted: number;
  readonly waiting: number;
}

/** pg_locks view of `pg_advisory_xact_lock[_shared](CONTENT_SCOPE_LOCK_CLASS, hashtext(storyId))`. */
export async function scopeLockState(
  observer: Client,
  storyId: string,
): Promise<ScopeLockState> {
  interface ScopeLockRow extends Record<string, unknown> {
    shared_granted: number;
    exclusive_granted: number;
    waiting: number;
  }
  const row = await queryOne<ScopeLockRow>(
    observer,
    `select count(*) filter (where granted and mode = 'ShareLock')::int as shared_granted,
            count(*) filter (where granted and mode = 'ExclusiveLock')::int as exclusive_granted,
            count(*) filter (where not granted)::int as waiting
     from pg_locks
     where locktype = 'advisory' and database = (select oid from pg_database where datname = current_database())
       and classid::bigint = $1 and objsubid = 2
       and objid::bigint = (hashtext($2::text)::bigint & 4294967295)`,
    [0x53504332, storyId],
  );
  return {
    sharedGranted: row.shared_granted,
    exclusiveGranted: row.exclusive_granted,
    waiting: row.waiting,
  };
}

/** Polls until `count` requests wait on the story's content scope lock (a condition wait, not a sleep). */
export async function waitForScopeWaiters(
  observer: Client,
  storyId: string,
  count: number,
  timeoutMs = 20000,
): Promise<ScopeLockState> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const state = await scopeLockState(observer, storyId);
    if (state.waiting >= count) {
      return state;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `timed out waiting for ${String(count)} scope-lock waiters`,
      );
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}

/**
 * The I-1 checker over `story_play_content` (STOR-INV-1 section 7.1). Returns one line per
 * violation; empty means the invariant holds: no authoritative row on an optional base, no
 * live row on an erased or missing base, an erased row holds no bytes or base, a live row
 * holds a payload, stored depth and chain_bytes are upper bounds of the true chain values,
 * depth <= 32 and at most 16 live dependents per base.
 */
export async function i1Violations(
  client: Client,
  storyId: string,
): Promise<string[]> {
  const rows = await queryRows<{ v: string }>(
    client,
    `with recursive c(target, base, plen, lvl, bytes) as (
       select digest, base_digest, octet_length(payload)::bigint, 0, 0::bigint
       from story_play_content where story_id = $1 and erased_at is null
       union all
       select c.target, k.base_digest, octet_length(k.payload)::bigint, c.lvl + 1, c.bytes + c.plen
       from c join story_play_content k on k.story_id = $1 and k.digest = c.base
       where c.lvl < 64
     ), truth as (
       select distinct on (target) target, lvl as true_depth, bytes as true_bytes
       from c order by target, lvl desc
     )
     select 'authoritative-on-optional-base ' || t.digest as v
       from story_play_content t join story_play_content b on b.story_id = t.story_id and b.digest = t.base_digest
       where t.story_id = $1 and t.erased_at is null and t.class = 'authoritative' and b.class = 'optional'
     union all
     select 'live-on-erased-or-missing-base ' || t.digest
       from story_play_content t left join story_play_content b on b.story_id = t.story_id and b.digest = t.base_digest
       where t.story_id = $1 and t.erased_at is null and t.base_digest is not null
         and (b.digest is null or b.erased_at is not null)
     union all
     select 'erased-keeps-data ' || digest from story_play_content
       where story_id = $1 and erased_at is not null and (payload is not null or base_digest is not null)
     union all
     select 'live-without-payload ' || digest from story_play_content
       where story_id = $1 and erased_at is null and payload is null
     union all
     select 'stored-bound-below-truth ' || t.digest || ' depth ' || r.depth || '<' || truth.true_depth
              || ' chain_bytes ' || r.chain_bytes || '<' || truth.true_bytes
       from truth join story_play_content r on r.story_id = $1 and r.digest = truth.target
       join story_play_content t on t.story_id = r.story_id and t.digest = r.digest
       where r.depth < truth.true_depth or r.chain_bytes < truth.true_bytes
     union all
     select 'depth-over-cap ' || digest from story_play_content
       where story_id = $1 and erased_at is null and depth > 32
     union all
     select 'dependents-over-cap ' || base_digest from story_play_content
       where story_id = $1 and erased_at is null and base_digest is not null
       group by base_digest having count(*) > 16`,
    [storyId],
  );
  return rows.map((r) => r.v);
}

// ---------------------------------------------------------------------------------------
// WVW-07 group-acceptance helpers (grep bounds, read/lock concurrency, effect records).
// ---------------------------------------------------------------------------------------

export function identityOf(h: WorkingHarness): FenceIdentity {
  return {
    storyId: h.storyId,
    userId: h.owner.userId,
    attemptId: h.attemptId,
    executorRef: h.executorRef,
  };
}

export function grepInvocation(): Invocation {
  const effectKey = key();
  return {
    effectKey,
    intentSha256: sha256(`grep:${effectKey}`),
    toolName: 'grep',
    toolVersion: '1',
    observe: () => undefined,
  };
}

/** One grep of one area of the harness's set; identity and options may be overridden. */
export function runGrep(
  h: WorkingHarness,
  o: {
    pattern: string;
    path?: string;
    deadlineMs?: number;
    signal?: AbortSignal;
    area?: WorkingArea;
    identity?: Partial<FenceIdentity>;
    invocation?: Invocation;
    maxResults?: number;
    db?: Database['db'];
  },
): Promise<GrepOutput> {
  const id = { ...identityOf(h), ...o.identity };
  const area = o.area ?? 'candidate';
  return grepSnapshot(
    {
      db: o.db ?? h.fx.runtime,
      storyId: id.storyId,
      userId: id.userId,
      attemptId: id.attemptId,
      executorRef: id.executorRef,
      fence: createFence(id),
      invocation: o.invocation ?? grepInvocation(),
      signal: o.signal ?? new AbortController().signal,
      ...(o.deadlineMs !== undefined && { deadlineMs: o.deadlineMs }),
    },
    [
      workingGrepMount({
        prefix: '',
        storyId: id.storyId,
        attemptId: id.attemptId,
        setId: h.setId,
        area,
      }),
    ],
    {
      pattern: o.pattern,
      path: o.path ?? '',
      caseSensitive: true,
      contextLines: 0,
      maxResults: o.maxResults ?? 100,
    },
  );
}

/** A filesystem provider with explicit database, identity and deadline (the harness mount fixes them). */
export function directMount(
  h: WorkingHarness,
  o: {
    db?: Database['db'];
    deadlineMs?: number;
    area?: WorkingArea;
    identity?: Partial<FenceIdentity>;
    effectKey?: string;
    intent?: string;
    disclose?: (disclosure: Disclosure) => void;
  } = {},
): Mount {
  const id = { ...identityOf(h), ...o.identity };
  effects += 1;
  const effectKey =
    o.effectKey ?? `direct-${String(effects)}-${String(Math.random())}`;
  const observed: Observation[] = [];
  const invocation: Invocation = {
    effectKey,
    intentSha256: sha256(o.intent ?? `intent:${effectKey}`),
    toolName: 'write_file',
    toolVersion: '1',
    observe: (x) => observed.push(x),
  };
  const area = o.area ?? 'candidate';
  const db = o.db ?? h.fx.runtime;
  const fence = createFence(id);
  return {
    invocation,
    observed,
    discard: (selection) =>
      discardChange(
        { db, storyId: id.storyId, setId: h.setId, area, fence, invocation },
        selection,
      ),
    fs: workingFilesystem({
      db,
      storyId: id.storyId,
      setId: h.setId,
      area,
      fence,
      readFence: createReadFence(id),
      invocation,
      ...(o.deadlineMs !== undefined && { deadlineMs: o.deadlineMs }),
      ...(o.disclose && { disclose: o.disclose }),
    }),
  };
}

/** A superuser transaction holding `LOCK TABLE ... IN <mode> MODE` until released. */
export async function holdTableLock(
  fx: StoryPlayFixture,
  table: string,
  mode = 'ACCESS EXCLUSIVE',
): Promise<{ release(): Promise<void> }> {
  const admin = testAdminUrl();
  admin.pathname = new URL(fx.migratorUrl).pathname;
  const client = new Client({ connectionString: admin.toString() });
  await client.connect();
  await client.query('begin');
  await client.query(`lock table ${table} in ${mode} mode`);
  let done = false;
  return {
    async release() {
      if (done) {
        return;
      }
      done = true;
      try {
        await client.query('commit');
      } finally {
        await client.end();
      }
    },
  };
}

/** Runtime-role backends of the fixture database, as a superuser observer sees them. */
export async function runtimeBackends(
  fx: StoryPlayFixture,
  where = 'true',
): Promise<
  {
    pid: number;
    state: string;
    wait_event_type: string | null;
    idle_ms: number;
    has_xmin: boolean;
    query: string;
  }[]
> {
  interface BackendRow extends Record<string, unknown> {
    pid: number;
    state: string;
    wait_event_type: string | null;
    idle_ms: number;
    has_xmin: boolean;
    query: string;
  }
  return withSuperuser(fx, (c) =>
    queryRows<BackendRow>(
      c,
      `select pid, state, wait_event_type, backend_xmin is not null as has_xmin, query,
              (extract(epoch from (clock_timestamp() - state_change)) * 1000)::int as idle_ms
       from pg_stat_activity
       where datname = current_database() and usename = 'game_runtime' and pid <> pg_backend_pid() and ${where}`,
    ),
  );
}

/** Polls until a runtime backend is idle in a transaction for `minMs` (the worker is matching). */
export async function waitForMatching(
  fx: StoryPlayFixture,
  minMs = 400,
  timeoutMs = 20000,
): Promise<{ pid: number; has_xmin: boolean }> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = (
      await runtimeBackends(fx, `state = 'idle in transaction'`)
    ).find((b) => b.idle_ms >= minMs);
    if (found) {
      return found;
    }
    if (Date.now() > deadline) {
      throw new Error('no backend is matching');
    }
    await new Promise((r) => setTimeout(r, 25));
  }
}

export async function effectRows(
  fx: StoryPlayFixture,
  attemptId: string,
): Promise<{ effect_key: string; ordinal: number; status: string }[]> {
  return withMigrator(fx, (c) =>
    queryRows<{ effect_key: string; ordinal: number; status: string }>(
      c,
      `select effect_key, ordinal::int as ordinal, status from story_play_tool_effect
       where attempt_id = $1 order by ordinal`,
      [attemptId],
    ),
  );
}

// ---------------------------------------------------------------------------------------
// WVW-R02 read settlement helpers.
// ---------------------------------------------------------------------------------------

/** The aggregate grep's host for the harness attempt, as one invocation. */
export function grepHost(
  h: WorkingHarness,
  invocation: Invocation = grepInvocation(),
): GrepHost {
  const id = identityOf(h);
  return {
    db: h.fx.runtime,
    ...id,
    fence: createFence(id),
    invocation,
    signal: new AbortController().signal,
    // Barrier tests wait on another connection; the operation deadline is not under test.
    deadlineMs: 60_000,
  };
}

/** The effect rows of one invocation key, with what they disclose. */
export async function effectsFor(
  fx: StoryPlayFixture,
  attemptId: string,
  effectKey: string,
): Promise<
  {
    status: string;
    served_observations:
      { scope: string; document_id: string; revision: number }[] | null;
    result_digest: string | null;
  }[]
> {
  interface EffectRow extends Record<string, unknown> {
    status: string;
    served_observations:
      { scope: string; document_id: string; revision: number }[] | null;
    result_digest: string | null;
  }
  return withMigrator(fx, (c) =>
    queryRows<EffectRow>(
      c,
      `select status, served_observations, result_digest from story_play_tool_effect
       where attempt_id = $1 and effect_key = $2`,
      [attemptId, effectKey],
    ),
  );
}

/** Replaces the attempt's executor on another connection; a held row lock fails it here. */
export async function replaceExecutor(
  h: Pick<WorkingHarness, 'fx' | 'storyId' | 'attemptId'> & {
    owner: Pick<WorkingHarness['owner'], 'userId'>;
  },
): Promise<void> {
  await withMigrator(h.fx, async (c) => {
    await c.query(`set lock_timeout = '1000ms'`);
    await c.query(
      `update story_member set can_read = can_read where story_id = $1 and user_id = $2`,
      [h.storyId, h.owner.userId],
    );
    await c.query(
      `update story_play_attempt set executor_ref = 'replacement' where id = $1`,
      [h.attemptId],
    );
  });
}
