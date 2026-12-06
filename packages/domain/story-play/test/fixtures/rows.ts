// Reusable row helpers for the Story Play native suites. Stories are created through the
// WVW-04 operations and admissions through `admitInTransaction`; raw SQL appears only for
// the setup steps no source function performs (adding a member, recording an executor).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { WorkspaceFilesystem } from '@mastra/core/workspace';
import { Client } from 'pg';
import {
  applyBatch,
  createCollection,
  readDocument,
  type Db,
  type Tx,
} from '@offscreen/document-collections';
import { createProfile } from '@offscreen/storyteller';
import { admitInTransaction } from '../../src/admission/admit.js';
import type {
  AdmitCommand,
  AdmitResult,
  LaunchCommand,
  RetryCommand,
} from '../../src/admission/command.js';
import { createFence, type FenceIdentity } from '../../src/attempts/fence.js';
import type { Invocation, Observation } from '../../src/effects/effects.js';
import { createReadFence } from '../../src/effects/read-fence.js';
import type { Selection } from '../../src/working/capture.js';
import { discardChange } from '../../src/working/discard.js';
import { workingFilesystem } from '../../src/working/filesystem.js';
import type { WorkingArea } from '../../src/working/views.js';
import type { StoryPlayFixture } from './postgres.js';

let n = 0;
export const key = () => `key-${++n}-${Math.random().toString(16).slice(2, 8)}`;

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
  if (r.status !== 'applied' || !r.revisionId) throw new Error('unreachable');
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
  if (r.kind !== 'created') throw new Error('unreachable');
  return { collectionId: r.collectionId, edition: 0 };
}

/** The Stories creation input without its operation id (the command key replaces it). */
export const storyInput = (pin: Pin, title = 'A story') => ({
  title,
  profilePin: pin,
  direction: 'Begin at dawn.',
  references: [],
});

export function launchCommand(
  actor: { userId: string },
  pin: Pin,
  extra: Partial<Record<string, unknown>> = {},
): LaunchCommand {
  return {
    kind: 'launch',
    actor,
    commandKey: key(),
    purpose: 'initialization',
    openingPolicy: 'continue',
    story: storyInput(pin),
    texts: {},
    terms: { selection: 'default' },
    ...extra,
  } as LaunchCommand;
}

export function retryCommand(
  actor: { userId: string },
  admitted: { storyId: string; admissionId: string },
  extra: Partial<Record<string, unknown>> = {},
): RetryCommand {
  return {
    kind: 'retry',
    actor,
    commandKey: key(),
    storyId: admitted.storyId,
    admissionId: admitted.admissionId,
    terms: {},
    ...extra,
  } as RetryCommand;
}

/** One READ COMMITTED admission transaction, as the finance composition owns it. */
export const admit = (db: Db, command: AdmitCommand): Promise<AdmitResult> =>
  db.transaction((tx) => admitInTransaction(tx, command));

export type Admitted = Extract<AdmitResult, { kind: 'admitted' }>;

export async function admitted(
  db: Db,
  command: AdmitCommand,
): Promise<Admitted> {
  const r = await admit(db, command);
  assert.equal(r.kind, 'admitted', JSON.stringify(r));
  return r as Admitted;
}

export interface LaunchedStory extends Admitted {
  readonly owner: { userId: string };
  /** Present when a second participant was added. */
  readonly participant?: { userId: string };
}

/** Creates a story and its first admission and attempt through a launch; optionally adds a participant. */
export async function launchStory(
  fx: StoryPlayFixture,
  options: {
    owner?: { userId: string };
    participant?: { userId: string; caps?: [boolean, boolean, boolean] };
    extra?: Partial<Record<string, unknown>>;
  } = {},
): Promise<LaunchedStory> {
  const owner = options.owner ?? alice;
  const pin = await newProfile(fx.runtime, owner.userId);
  const result = await admitted(
    fx.runtime,
    launchCommand(owner, pin, options.extra),
  );
  if (options.participant)
    await addMember(
      fx,
      result.storyId,
      options.participant.userId,
      options.participant.caps,
    );
  return {
    ...result,
    owner,
    ...(options.participant && {
      participant: { userId: options.participant.userId },
    }),
  };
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
  if (created.kind !== 'created') throw new Error('unreachable');
  const paths = Object.keys(bodies);
  if (paths.length === 0)
    return {
      collectionId: created.collectionId,
      edition: 0,
      documents: new Map(),
    };
  const result = await applyBatch(
    db,
    { userId: owner },
    {
      collectionId: created.collectionId,
      operationId: randomUUID(),
      baseEdition: 0,
      changes: paths.map((path) => ({
        kind: 'create',
        path,
        title: path,
        mediaType: 'text/markdown',
        body: bodies[path]!,
      })),
    },
  );
  assert.equal(result.kind, 'committed', JSON.stringify(result));
  if (result.kind !== 'committed') throw new Error('unreachable');
  const documents = new Map<
    string,
    { documentId: string; digest: string; body: string }
  >();
  for (const c of result.changed)
    documents.set(c.path, {
      documentId: c.documentId,
      digest: sha256(bodies[c.path]!),
      body: bodies[c.path]!,
    });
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
 * A launched story with a running, executor-bound attempt and one open working set over a
 * base collection (`base` path to body; none means an empty source). The base reader is
 * the Collections read API; nothing is hand-decoded.
 */
export async function openWorking(
  fx: StoryPlayFixture,
  options: {
    owner?: { userId: string };
    participant?: { userId: string; caps?: [boolean, boolean, boolean] };
    base?: Readonly<Record<string, string>>;
    launched?: LaunchedStory;
    attemptId?: string;
  } = {},
): Promise<WorkingHarness> {
  const owner = options.owner ?? alice;
  const launched =
    options.launched ??
    (await launchStory(fx, {
      owner,
      ...(options.participant && { participant: options.participant }),
    }));
  const attemptId = options.attemptId ?? launched.attemptId!;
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
    if (documentId === undefined) throw new Error(`no base document ${digest}`);
    const r = await readDocument(tx, owner, {
      ref: { collectionId: base.collectionId, edition: base.edition },
      documentId,
    });
    if (r.kind !== 'ok') throw new Error(`base read: ${r.kind}`);
    return r.text;
  };
  const identity: FenceIdentity = {
    storyId: launched.storyId,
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
    const effectKey = o.effectKey ?? `effect-${effects}`;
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
            storyId: launched.storyId,
            setId,
            area,
            fence,
            invocation,
          },
          selection,
        ),
      fs: workingFilesystem({
        db: fx.runtime,
        storyId: launched.storyId,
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
    storyId: launched.storyId,
    admissionId: launched.admissionId,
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
  const admin = new URL(process.env.DB_TEST_ADMIN_URL!);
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
    const { rows } = await observer.query(
      `select count(*)::int as n from pg_stat_activity
       where datname = current_database() and wait_event_type = 'Lock'`,
    );
    if (rows[0].n >= count) return;
    if (Date.now() > deadline)
      throw new Error(`timed out waiting for ${count} blocked backends`);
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
        timer = setTimeout(
          () => reject(new Error(`timed out after ${ms} ms (deadlock?)`)),
          ms,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
