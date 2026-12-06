// Reusable row helpers for the Story Play native suites. Stories are created through the
// WVW-04 operations and admissions through `admitInTransaction`; raw SQL appears only for
// the setup steps no source function performs (adding a member, recording an executor).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createCollection, type Db } from '@offscreen/document-collections';
import { createProfile } from '@offscreen/storyteller';
import { admitInTransaction } from '../../src/admission/admit.js';
import type {
  AdmitCommand,
  AdmitResult,
  LaunchCommand,
  RetryCommand,
} from '../../src/admission/command.js';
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
