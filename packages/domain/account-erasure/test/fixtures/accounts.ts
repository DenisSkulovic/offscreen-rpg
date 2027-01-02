// Accounts with everything an account can have, written through the owners' services where one
// offers it and as SQL where none does.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Db } from '@offscreen/db';
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  createDocumentCollectionServices,
  prepareManagedEdition,
} from '@offscreen/document-collections';
import { createStoryServices } from '@offscreen/stories';
import { createStorytellerServices } from '@offscreen/storyteller';
import { createTextStore } from '@offscreen/text-versioning/store';

const collections = createDocumentCollectionServices();
const stories = createStoryServices();
const profiles = createStorytellerServices();
const texts = createTextStore();

export interface Account {
  readonly userId: string;
  readonly sessionId: string;
  /** A word of this account alone, in every text of it that an erasure removes. */
  readonly mark: string;
  readonly storyId: string;
  /** The collection that its story refers to. */
  readonly referenceId: string;
  /** A collection that nothing refers to. */
  readonly sparseId: string;
}

/** Letters only, so that a search finds it in any encoding of a row. */
const word = () =>
  `mark${randomUUID()
    .replaceAll('-', '')
    .replaceAll(/\d/g, (d) => 'ghijklmnop'.charAt(Number(d)))}`;

async function insert(
  fx: TestDatabase,
  table: string,
  row: Readonly<Record<string, unknown>>,
) {
  const names = Object.keys(row);
  await fx.admin.query(
    `insert into "${table}" (${names.join(', ')}) values (${names.map((_, i) => `$${String(i + 1)}`).join(', ')})`,
    Object.values(row),
  );
}

/** Rows that no service writes alone: the keys and triggers that would need their writer are off. */
async function seed(
  fx: TestDatabase,
  table: string,
  row: Readonly<Record<string, unknown>>,
) {
  await fx.admin.query('set session_replication_role = replica');
  await insert(fx, table, row);
  await fx.admin.query('set session_replication_role = origin');
}

async function signedUp(fx: TestDatabase, mark: string) {
  const userId = `user-${randomUUID()}`;
  const sessionId = `session-${randomUUID()}`;
  await insert(fx, 'user', {
    id: userId,
    name: mark,
    email: `${mark}@example.test`,
    image: `https://picture.test/${mark}`,
    updated_at: new Date(),
  });
  await insert(fx, 'session', {
    id: sessionId,
    token: randomUUID(),
    user_id: userId,
    user_agent: mark,
    expires_at: new Date(Date.now() + 86_400_000),
    updated_at: new Date(),
  });
  await insert(fx, 'account', {
    id: randomUUID(),
    account_id: mark,
    provider_id: 'github',
    user_id: userId,
    access_token: mark,
    updated_at: new Date(),
  });
  return { userId, sessionId };
}

async function profile(db: Db, userId: string, text: string) {
  const made = await profiles.creation.create(db, {
    actorId: userId,
    requestKey: randomUUID(),
    content: {
      name: text,
      description: text,
      body: text,
      presentation: {},
      skillVersionIds: [],
    },
  });
  assert.ok(made.status === 'applied' && made.revisionId);
  return { profileId: made.profileId, revisionId: made.revisionId };
}

const document = (mark: string) => ({
  kind: 'create',
  path: `${mark}.md`,
  title: mark,
  mediaType: 'text/markdown',
  body: mark,
});

export async function collection(db: Db, userId: string, mark: string) {
  const made = await collections.collections.createCollection(
    db,
    { userId },
    { operationId: randomUUID(), title: mark },
  );
  assert.ok(made.kind === 'created');
  const written = await collections.writing.applyBatch(
    db,
    { userId },
    {
      collectionId: made.collectionId,
      operationId: randomUUID(),
      baseEdition: 0,
      changes: [document(mark)],
    },
  );
  assert.equal(written.kind, 'committed', JSON.stringify(written));
  return made.collectionId;
}

/** A document of the story's own Library, as a publication would write it. */
async function fillLibrary(fx: TestDatabase, storyId: string, mark: string) {
  const { rows } = await fx.admin.query<{
    id: string;
    scope: string;
    actor: string;
  }>(
    `select c.id, c.manager_scope_id as scope, c.creator_user_id as actor
       from story s join document_collection c on c.id = s.managed_collection_id where s.id = $1`,
    [storyId],
  );
  const [library] = rows;
  assert.ok(library !== undefined);
  const manager = { scopeId: library.scope, actorId: library.actor };
  const ready = prepareManagedEdition(manager, {
    collectionId: library.id,
    operationId: randomUUID(),
    baseEdition: 0,
    changes: [document(mark)],
  });
  assert.ok(ready.kind === 'ok');
  const written = await fx.db.transaction((tx) =>
    collections.managed.commitEdition(tx, manager, ready.prepared),
  );
  assert.equal(written.kind, 'committed', JSON.stringify(written));
}

/** A published passage with an offered and an asked picture. */
async function fillStory(
  fx: TestDatabase,
  storyId: string,
  userId: string,
  mark: string,
) {
  const textId = await fx.db.transaction(async (tx) =>
    texts.putText(tx, storyId, await texts.prepareText(mark)),
  );
  await seed(fx, 'story_passage', {
    story_id: storyId,
    number: 1,
    title: mark,
    text_id: textId,
    options: JSON.stringify([mark]),
    profile_revision: 1,
    at_hand: '[]',
    step_id: randomUUID(),
  });
  await seed(fx, 'story_illustration_offer', {
    story_id: storyId,
    passage_number: 1,
    number: 1,
    place: 0,
    shape: 'square',
    title: mark,
    description: mark,
    prompt: mark,
  });
  const jobId = randomUUID();
  await seed(fx, 'model_image_job', {
    id: jobId,
    operation_id: randomUUID(),
    consumer: 'illustration',
    subject: storyId,
    route: 'scripted',
    submission: 'accepted',
    request_id: 'a-request',
    deadline: new Date(),
  });
  await seed(fx, 'story_illustration', {
    id: randomUUID(),
    story_id: storyId,
    passage_number: 1,
    offer_number: 1,
    actor_id: userId,
    job_id: jobId,
  });
}

/** An account with a story, its Library and pictures, collections and profiles. */
export async function account(fx: TestDatabase): Promise<Account> {
  const mark = word();
  const { userId, sessionId } = await signedUp(fx, mark);
  // The story's own profile has none of the words: a private revision that an erased story used
  // stays (a known defect of Storyteller).
  const used = await profile(fx.db, userId, 'Narrate plainly.');
  await profile(fx.db, userId, mark);
  const referenceId = await collection(fx.db, userId, mark);
  const sparseId = await collection(fx.db, userId, mark);
  const made = await stories.creation.create(
    fx.db,
    { userId },
    {
      operationId: randomUUID(),
      profile: used,
      direction: mark,
      storytellerPrompt: mark,
      references: [referenceId],
    },
  );
  assert.ok(made.kind === 'created', JSON.stringify(made));
  await fillLibrary(fx, made.storyId, mark);
  await fillStory(fx, made.storyId, userId, mark);
  await insert(fx, 'billing_membership_ending', {
    id: randomUUID(),
    user_id: userId,
  });
  return {
    userId,
    sessionId,
    mark,
    storyId: made.storyId,
    referenceId,
    sparseId,
  };
}

/** Closed that long ago, as no operation does yet. */
export async function close(
  fx: TestDatabase,
  { userId }: Account,
  ago: string,
) {
  await fx.admin.query(
    `insert into account_closure (user_id, closed_at) values ($1, now() - $2::interval)`,
    [userId, ago],
  );
}

/**
 * A story and a collection of the first, which the second takes part in. Nobody can be invited yet,
 * so the membership of the story is written as SQL.
 */
export async function share(fx: TestDatabase, owner: Account, other: Account) {
  const used = await profile(fx.db, owner.userId, 'Narrate plainly.');
  const made = await stories.creation.create(
    fx.db,
    { userId: owner.userId },
    {
      operationId: randomUUID(),
      profile: used,
      direction: 'A shared road.',
      references: [],
    },
  );
  assert.ok(made.kind === 'created');
  await fillLibrary(fx, made.storyId, 'Sharedlibrary');
  await fillStory(fx, made.storyId, owner.userId, 'Sharedpassage');
  await insert(fx, 'story_member', {
    id: randomUUID(),
    story_id: made.storyId,
    user_id: other.userId,
    can_admin: false,
    can_read: true,
    can_play: true,
  });
  const collectionId = await collection(fx.db, owner.userId, 'Sharednotes');
  const granted = await collections.collections.setRole(
    fx.db,
    { userId: owner.userId },
    {
      collectionId,
      operationId: randomUUID(),
      userId: other.userId,
      role: 'reader',
    },
  );
  assert.equal(granted.kind, 'grant-added');
  return { storyId: made.storyId, collectionId };
}
