import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { createStorytellerServices } from '@offscreen/storyteller';
import {
  adoptable,
  administrator,
  alice,
  beginning,
  creation,
  chosen,
  defaultHead,
  digestOf,
  id,
  member,
  noCollection,
  noRole,
  profileRoot,
  receipt,
  root,
  selectable,
  steps,
  storyId,
  unused,
} from '../../test/fixtures/scripted.js';
import { ConfigurationChoiceService } from '../configuration/configuration-choice.service.js';
import { ConfigurationRepository } from '../configuration/configuration.repository.js';
import { ConfigurationService } from '../configuration/configuration.service.js';
import { MemberRepository } from '../members/member.repository.js';
import { ReceiptRepository } from '../receipts/receipt.repository.js';
import { RequestReceiptService } from '../receipts/request-receipt.service.js';
import { StoryCreationRefused } from '../story/story.errors.js';
import { StoryRepository } from '../story/story.repository.js';
import { StoryCreationService } from './story-creation.service.js';

const stories = new StoryRepository();
const receipts = new RequestReceiptService(
  new ReceiptRepository(),
  stories,
  new MemberRepository(),
);
const collections = createDocumentCollectionServices();
const service = new StoryCreationService(
  receipts,
  collections.managed,
  stories,
  new ConfigurationService(
    receipts,
    new ConfigurationChoiceService(
      createStorytellerServices().pins,
      collections.adoption,
    ),
    new ConfigurationRepository(),
    stories,
  ),
);

// The fingerprint names the title that every start has had; the request carries none any more.
const creationDigest = digestOf('create-story', {
  ...creation,
  title: 'Untitled story',
});
const input = { ...creation, operationId: 'k' };
const pinned = { ...creation, profile: chosen, operationId: 'k' };

test('STY-29 STY-31 a repeated creation replays its stored result for a current member and writes nothing', async () => {
  const { db, statements } = scriptedDatabase([
    receipt('create-story', creationDigest),
    root(3),
    administrator,
  ]);
  assert.deepEqual(await service.create(db, alice, input), {
    kind: 'created',
    storyId,
    configurationRevision: 2,
    replayed: true,
  });
  assert.equal(statements.length, 5);
});

// Computed from the text as it was stored beside the fingerprint. A record made then keeps its
// answer only while the same request gives the same fingerprint.
test('STY-30 STY-52 STY-53 a record that holds only the fingerprint of the version 2 text replays the same request, and one changed character conflicts', async () => {
  const stored = createHash('sha256')
    .update(
      '{"action":"create-story","actor":"alice","input":{"direction":"Begin.","profile":"default","references":[],"title":"Untitled story"},"v":2}',
    )
    .digest('hex');
  const again = (changed: object) =>
    service.create(
      scriptedDatabase([
        receipt('create-story', stored),
        root(3),
        administrator,
      ]).db,
      alice,
      { ...input, ...changed },
    );
  assert.deepEqual(await again({}), {
    kind: 'created',
    storyId,
    configurationRevision: 2,
    replayed: true,
  });
  for (const changed of [
    { direction: 'Begin!' },
    { references: [id(9)] },
    { storytellerPrompt: 'P' },
  ]) {
    assert.deepEqual(await again(changed), { kind: 'operation-conflict' });
  }
});

// The literal is `printf '%s' '<text>' | sha256sum` of this canonical text, on one line:
// {"action":"create-story","actor":"bob","input":{"direction":"Begin.",
// "profile":{"profileId":"00000000-0000-4000-8000-000000000007","revisionId":"00000000-0000-4000-8000-000000000008"},
// "references":["00000000-0000-4000-8000-000000000009","00000000-0000-4000-8000-000000000010"],
// "storytellerPrompt":"Like a pirate.","title":"Untitled story"},"v":2}
test('STY-30 STY-53 a start with a pinned profile, references and a storyteller prompt keeps its recorded fingerprint, which names its user', async () => {
  const stored =
    'fc125b5a63fce5b2334ed7b39b9ae13937ff87bd68e0ed233478e081c0d84226';
  const { db } = scriptedDatabase([
    {
      ...receipt('create-story', stored),
      values: ['bob', 'create-story', 'k'],
    },
    root(3),
    member('bob', [true, true, true]),
  ]);
  assert.deepEqual(
    await service.create(
      db,
      { userId: 'bob' },
      {
        ...pinned,
        references: [id(9), id(10)],
        storytellerPrompt: 'Like a pirate.',
      },
    ),
    { kind: 'created', storyId, configurationRevision: 2, replayed: true },
  );
});

test('STY-31 STY-44 STY-52 Idempotency: a creation whose story is gone tells nothing, and one whose managed collection another request made conflicts', async () => {
  const gone = scriptedDatabase([
    receipt('create-story', creationDigest),
    root(),
  ]);
  assert.deepEqual(await service.create(gone.db, alice, input), {
    kind: 'not-available',
  });
  const foreign = scriptedDatabase([
    unused('create-story'),
    { statement: 'insert into "document_collection"' },
    {
      statement: 'from "document_collection"',
      values: ['alice'],
      answer: [{ id: id(6), digest: 'of another request' }],
    },
  ]);
  assert.deepEqual(await service.create(foreign.db, alice, input), {
    kind: 'operation-conflict',
  });
});

test('STY-5 STY-13 STY-14 STY-15 a refused creation names the profile or the position of the reference, and rolls back', async () => {
  for (const [facts, change, outcome] of [
    [
      [profileRoot()],
      {},
      { kind: 'not-available', subject: { kind: 'profile' } },
    ],
    [
      [defaultHead(false)],
      { profile: 'default' },
      { kind: 'not-available', subject: { kind: 'profile' } },
    ],
    [[profileRoot('custom'), noRole], {}, { kind: 'copy-first' }],
    [
      [...selectable, noCollection(id(9))],
      { references: [id(10), id(9)] },
      { kind: 'not-available', subject: { kind: 'reference', position: 1 } },
    ],
    [
      [...selectable, noCollection(id(9))],
      { references: [id(9), id(10)] },
      { kind: 'not-available', subject: { kind: 'reference', position: 0 } },
    ],
  ] as const) {
    const { db, statements } = scriptedDatabase([...beginning, ...facts]);
    assert.deepEqual(
      await service.create(db, alice, { ...pinned, ...change }),
      outcome,
    );
    assert.equal(statements.at(-1)?.text, 'rollback');
  }
});

test('STY-14 inside a caller transaction a refusal is thrown out of a savepoint that rolls back', async () => {
  const { db, statements } = scriptedDatabase([...beginning, profileRoot()]);
  await db.transaction(async (tx) => {
    await assert.rejects(
      service.createInTransaction(tx, alice, pinned),
      StoryCreationRefused,
    );
  });
  const words = statements.map(({ text }) => text.split(' ')[0]);
  assert.equal(words.filter((word) => word === 'savepoint').length, 1);
  assert.deepEqual(words.slice(-2), ['rollback', 'commit']);
});

test('STY-13 STY-41 a creation writes its library, story, owner, configuration and receipt in lock order, in one transaction', async () => {
  const { db, statements } = scriptedDatabase([
    ...beginning,
    ...selectable,
    { statement: 'insert into "story_configuration"' },
    { statement: 'insert into "story_receipt"', answer: [{ key: 'k' }] },
  ]);
  await service.create(db, alice, pinned);
  assert.deepEqual(steps(statements), [
    'begin',
    'select story_receipt',
    'savepoint',
    'insert document_collection',
    'insert collection_edition',
    'insert story',
    'insert story_member',
    'select storyteller_profile for share',
    'select storyteller_profile_member',
    'select storyteller_profile_revision',
    'insert story_configuration',
    'insert story_receipt',
    'release',
    'commit',
  ]);
});

test('STY-16 STY-80 Creation: default is the current default revision, and each reference its current edition under an alias of its own, in request order', async () => {
  const referenced: unknown[] = [];
  const { db, statements } = scriptedDatabase([
    ...beginning,
    defaultHead(true),
    ...selectable,
    {
      statement: "current_setting('transaction_isolation')",
      answer: [{ level: 'read committed' }],
    },
    ...adoptable(id(10), 2, 'The Bell'),
    ...adoptable(id(9), 5, 'The bell!'),
    {
      statement: 'insert into "story_configuration"',
      values: [1, chosen.profileId, chosen.revisionId],
    },
    {
      statement: 'insert into "story_configuration_reference"',
      answer: ({ values }) => {
        referenced.push(...values);
        return [];
      },
    },
    { statement: 'insert into "story_receipt"', answer: [{ key: 'k' }] },
  ]);
  const result = await service.create(db, alice, {
    ...pinned,
    profile: 'default',
    references: [id(10), id(9)],
  });
  assert.ok(result.kind === 'created');
  // Story Play finds the story's Library by this scope.
  assert.ok(
    statements
      .find(({ text }) => text.startsWith('insert into "document_collection"'))
      ?.values.includes(`story:${result.storyId}`),
  );
  // The story is the adopter of what it takes in (STY-80).
  assert.deepEqual(
    statements
      .filter(({ text }) =>
        text.startsWith('insert into "collection_adoption"'),
      )
      .map(({ values }) => values[2]),
    [result.storyId, result.storyId],
  );
  assert.deepEqual(referenced, [
    ...[result.storyId, 1, id(10), 2, 'the-bell'],
    ...[result.storyId, 1, id(9), 5, 'the-bell-2'],
  ]);
});

test('STY-17 STY-29 Idempotency: a creation that loses to a concurrent identical one replays its story; a lost connection is no refusal', async () => {
  let digest: unknown;
  const { db } = scriptedDatabase([
    { ...unused('create-story'), times: 1 },
    {
      statement: 'insert into "document_collection"',
      answer: ({ values }) => {
        digest = values.find((v) => /^[0-9a-f]{64}$/.test(String(v)));
        return [];
      },
    },
    {
      statement: 'from "document_collection"',
      answer: () => [{ id: id(6), digest }],
    },
    receipt('create-story', creationDigest),
    root(2),
    administrator,
  ]);
  assert.deepEqual(await service.create(db, alice, input), {
    kind: 'created',
    storyId,
    configurationRevision: 2,
    replayed: true,
  });
  const lost = new Error('connection lost');
  await assert.rejects(
    service.create(
      scriptedDatabase([{ ...unused('create-story'), answer: lost }]).db,
      alice,
      pinned,
    ),
    (error: Error) => error.cause === lost,
  );
});

test('STY-58 a managed collection that exists without a story receipt is an integrity failure', async () => {
  let digest: unknown;
  const { db } = scriptedDatabase([
    unused('create-story'),
    {
      statement: 'insert into "document_collection"',
      answer: ({ values }) => {
        digest = values.find((v) => /^[0-9a-f]{64}$/.test(String(v)));
        return [];
      },
    },
    {
      statement: 'from "document_collection"',
      answer: () => [{ id: id(6), digest }],
    },
  ]);
  await assert.rejects(service.create(db, alice, input), {
    message: 'managed collection exists without a story receipt',
  });
});

test('STY-13 STY-52 Idempotency: a creation commits under its key, and conflicts and rolls back when the key was taken meanwhile', async () => {
  for (const [written, kind, end] of [
    [[{ key: 'k' }], 'created', 'commit'],
    [[], 'operation-conflict', 'rollback'],
  ] as const) {
    const { db, statements } = scriptedDatabase([
      ...beginning,
      ...selectable,
      {
        statement: 'insert into "story_configuration"',
        values: [1, chosen.profileId, chosen.revisionId],
      },
      {
        statement: 'insert into "story_receipt"',
        values: ['alice', 'k', 'create-story', 1],
        answer: written,
      },
    ]);
    assert.equal((await service.create(db, alice, pinned)).kind, kind);
    assert.equal(statements.at(-1)?.text, end);
  }
});

/** Every creative field a request once could carry, and one nobody ever named. */
const otherCreativeFields = [
  { creativeSettings: { overrides: {}, inventionPreset: 'open-world' } },
  { inventionPreset: 'open-world' },
  { tone: 'wry' },
  {
    origin: {
      kind: 'template',
      pin: { key: 'bell', version: 1, digest: 'a'.repeat(64) },
    },
  },
  { template_key: 'bell' },
];

test('STY-8 a creation that carries any other creative field is refused before any query', async () => {
  const { db, statements } = scriptedDatabase();
  for (const extra of otherCreativeFields) {
    const created = await db.transaction((tx) =>
      service.createInTransaction(tx, alice, { ...input, ...extra }),
    );
    assert.equal(created.kind, 'invalid-input', JSON.stringify(extra));
  }
  assert.deepEqual(
    statements.filter(({ text }) => !/^(begin|commit)/.test(text)),
    [],
  );
});

test('STY-47 STY-62 a creation by a malformed actor is invalid input before any query', async () => {
  const { db, statements } = scriptedDatabase();
  const refused = await service.create(db, { userId: '' }, input);
  assert.equal(refused.kind, 'invalid-input');
  assert.deepEqual(
    statements.map(({ text }) => text.split(' ')[0]),
    ['begin', 'commit'],
  );
});

// Selected intent without an implementation; each becomes a test when it is built.
test.todo(
  'STY-33 a draft is saved, listed, read, replaced and deleted by its account alone',
);
test.todo(
  'STY-34 a draft keeps its text exactly and refuses one above the bound',
);
test.todo('STY-36 a repeated save replays and a stale one is refused');
test.todo('STY-37 starting from a draft removes it in the same transaction');

test('STY-77 a new story is named by the first words of its Story Prompt, and its request carries no title', async () => {
  const { db, statements } = scriptedDatabase([
    ...beginning.slice(0, 3),
    { statement: 'insert into "story"' },
    ...beginning.slice(4),
    profileRoot(),
  ]);
  await service.create(db, alice, {
    ...pinned,
    direction: '# The  lighthouse\nat night',
  });
  const inserted = statements.find(({ text }) =>
    text.startsWith('insert into "story" '),
  );
  assert.ok(inserted?.values.includes('The lighthouse at night'));
  const refused = await service.create(scriptedDatabase([]).db, alice, {
    ...pinned,
    title: 'Mine',
  });
  assert.equal(refused.kind, 'invalid-input');
});
