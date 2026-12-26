import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  administrator,
  alice,
  asV1,
  creation,
  id,
  member,
  receipt,
  root,
  save,
  steps,
  storyId,
  unused,
  type Capabilities,
} from '../../test/fixtures/scripted.js';
import { MemberRepository } from '../members/member.repository.js';
import { StoryRepository } from '../story/story.repository.js';
import { intentDigest, requestIntent } from './identity.rules.js';
import { ReceiptRepository } from './receipt.repository.js';
import { RequestReceiptService } from './request-receipt.service.js';

const service = new RequestReceiptService(
  new ReceiptRepository(),
  new StoryRepository(),
  new MemberRepository(),
);

const storedIntent = JSON.stringify({
  v: 2,
  action: 'create-story',
  actor: 'u',
  input: {
    title: 'T',
    profile: 'default',
    direction: 'D',
    references: [],
  },
});

const promptRequest = {
  title: 'T',
  profile: 'default',
  direction: 'D',
  references: [],
};

/** A key used once, for a story whose creator still is, or no longer is, a member. */
function creationDb(isMember: boolean, intent = storedIntent) {
  const used = {
    intent,
    digest: 'd',
    storyId: id(7),
    resultConfigurationRevision: 1,
  };
  return scriptedDatabase([
    {
      statement: 'from "story_receipt"',
      values: ['u', 'create-story', 'key-1'],
      answer: [used],
    },
    {
      statement: 'from "story_member"',
      values: ['u', id(7)],
      answer: isMember ? [{ id: id(9) }] : [],
    },
  ]);
}

test('STY-4 STY-51 readCreation replays a request that agrees on the fields it names, and writes nothing', async () => {
  const { db, statements } = creationDb(true);
  for (const request of [undefined, promptRequest]) {
    assert.deepEqual(
      await db.transaction((tx) =>
        service.readCreation(tx, { userId: 'u' }, 'key-1', request),
      ),
      { kind: 'replayed', storyId: id(7) },
    );
  }
  assert.deepEqual(steps(statements).slice(0, 4), [
    'begin',
    'select story_receipt',
    'select story_member',
    'commit',
  ]);
});

test('STY-51 readCreation reports a conflict when a field differs', async () => {
  const { db } = creationDb(true);
  for (const request of [
    { ...promptRequest, title: 'Other' },
    { ...promptRequest, direction: 'Elsewhere.' },
  ]) {
    assert.deepEqual(
      await db.transaction((tx) =>
        service.readCreation(tx, { userId: 'u' }, 'key-1', request),
      ),
      { kind: 'conflict' },
    );
  }
});

test('STY-51 STY-53 readCreation never replays an intent stored in an earlier format', async () => {
  const { db } = creationDb(true, storedIntent.replace('"v":2', '"v":1'));
  assert.deepEqual(
    await db.transaction((tx) =>
      service.readCreation(tx, { userId: 'u' }, 'key-1', promptRequest),
    ),
    { kind: 'conflict' },
  );
});

test('STY-4 readCreation is none for a removed member, an unused key and an invalid key', async () => {
  const removed = creationDb(false);
  assert.deepEqual(
    await removed.db.transaction((tx) =>
      service.readCreation(tx, { userId: 'u' }, 'key-1', promptRequest),
    ),
    { kind: 'none' },
  );
  const unkeyed = scriptedDatabase([
    { statement: 'from "story_receipt"', values: ['u', 'key-1'] },
  ]);
  assert.deepEqual(
    await unkeyed.db.transaction((tx) =>
      service.readCreation(tx, { userId: 'u' }, 'key-1'),
    ),
    { kind: 'none' },
  );
  const invalid = scriptedDatabase();
  for (const [userId, key] of [
    ['u', 'k\0'],
    ['', 'key-1'],
  ] as const) {
    assert.deepEqual(
      await invalid.db.transaction((tx) =>
        service.readCreation(tx, { userId }, key),
      ),
      { kind: 'none' },
    );
  }
  assert.deepEqual(steps(invalid.statements), [
    'begin',
    'commit',
    'begin',
    'commit',
  ]);
});

const creationIntent = requestIntent('create-story', alice, creation);
const replayOfCreation = async (facts: ExpectedStatement[]) => {
  const { db, statements } = scriptedDatabase(facts);
  const result = await db.transaction((tx) =>
    service.replayCreation(tx, alice, 'k', {
      intent: creationIntent,
      digest: intentDigest(creationIntent),
    }),
  );
  return { result, statements };
};

test('STY-29 STY-31 STY-52 Idempotency: a creation replays for a current member, conflicts on another intent, and tells a removed member nothing', async () => {
  const again = async (intent: string, can?: Capabilities) => {
    const { result } = await replayOfCreation([
      receipt('create-story', intent),
      root(3),
      member('alice', can),
    ]);
    return result;
  };
  const reader: Capabilities = [false, true, false];
  assert.deepEqual(await again(creationIntent, reader), {
    kind: 'created',
    storyId,
    configurationRevision: 2,
    replayed: true,
  });
  const other = creationIntent.replace('Begin.', 'Changed.');
  for (const intent of [other, asV1(creationIntent)]) {
    assert.deepEqual(await again(intent, reader), {
      kind: 'operation-conflict',
    });
  }
  for (const intent of [creationIntent, other]) {
    assert.deepEqual(await again(intent), { kind: 'not-available' });
  }
});

test('STY-31 STY-41 a creation replay share-locks the story root, then the member row', async () => {
  const { statements } = await replayOfCreation([
    receipt('create-story', creationIntent),
    root(3),
    member('alice', [false, true, false]),
  ]);
  assert.deepEqual(steps(statements), [
    'begin',
    'select story_receipt',
    'select story for share',
    'select story_member for share',
    'commit',
  ]);
});

test('STY-31 STY-44 a creation replay of a missing story is not-available, and an unused key is no replay', async () => {
  const gone = await replayOfCreation([
    receipt('create-story', creationIntent),
    root(),
  ]);
  assert.deepEqual(gone.result, { kind: 'not-available' });
  const fresh = await replayOfCreation([unused('create-story')]);
  assert.equal(fresh.result, undefined);
});

test('STY-58 a creation receipt without a result is an integrity failure', async () => {
  for (const result of [{ story_id: null }, { revision: null }]) {
    await assert.rejects(
      replayOfCreation([receipt('create-story', creationIntent, 'd', result)]),
      { message: 'create-story receipt without a result' },
    );
  }
});

const { key: _, ...saved } = save;
const saveIntent = requestIntent('save-configuration', alice, {
  ...saved,
  profilePin: null,
});
const request = { intent: saveIntent, digest: intentDigest(saveIntent) };
const admit = async (facts: ExpectedStatement[]) => {
  const { db, statements } = scriptedDatabase(facts);
  const result = await db.transaction((tx) =>
    service.admitSave(tx, alice, save, request),
  );
  return { result, statements };
};

test('STY-29 STY-30 STY-52 STY-53 Idempotency: a save replays its first result after later revisions; a different or earlier-format intent conflicts, whatever its digest', async () => {
  const after = async (stored: ExpectedStatement) =>
    (await admit([root(3), administrator, stored])).result;
  assert.deepEqual(await after(receipt('save-configuration', saveIntent)), {
    kind: 'saved',
    storyId,
    configurationRevision: 2,
    replayed: true,
  });
  const other = saveIntent.replace('Begin.', 'Changed.');
  for (const stored of [
    receipt('save-configuration', other),
    receipt('save-configuration', other, intentDigest(saveIntent)),
    receipt('save-configuration', asV1(saveIntent)),
  ]) {
    assert.deepEqual(await after(stored), { kind: 'operation-conflict' });
  }
});

test('STY-52 a save receipt of another story, or without a result, conflicts', async () => {
  for (const result of [{ story_id: id(99) }, { revision: null }]) {
    const stored = receipt(
      'save-configuration',
      saveIntent,
      request.digest,
      result,
    );
    assert.deepEqual(
      (await admit([root(3), administrator, stored])).result,
      { kind: 'operation-conflict' },
      JSON.stringify(result),
    );
  }
});

test('STY-18 STY-32 STY-44 only a current administrator of an existing story is admitted, and only on the current revision', async () => {
  for (const [facts, outcome] of [
    [[root()], { kind: 'not-available' }],
    [[root(1), member('alice')], { kind: 'not-available' }],
    [
      [root(1), member('alice', [false, true, true])],
      { kind: 'not-available' },
    ],
    [
      [root(3), administrator, unused('save-configuration')],
      { kind: 'stale-revision', currentRevision: 3 },
    ],
    [
      [root(1), administrator, unused('save-configuration')],
      { kind: 'admitted', currentRevision: 1 },
    ],
  ] as const) {
    assert.deepEqual((await admit([...facts])).result, outcome);
  }
});

test('STY-31 STY-41 a save locks the story root, then the administrator row, before it reads the receipt', async () => {
  const { statements } = await admit([
    root(1),
    administrator,
    unused('save-configuration'),
  ]);
  assert.deepEqual(steps(statements), [
    'begin',
    'select story for no key update',
    'select story_member for share',
    'select story_receipt',
    'commit',
  ]);
});

test('STY-29 recording answers whether the receipt was written', async () => {
  for (const [rows, written] of [
    [[{ key: 'k' }], true],
    [[], false],
  ] as const) {
    const { db } = scriptedDatabase([
      { statement: 'insert into "story_receipt"', answer: rows },
    ]);
    assert.equal(
      await db.transaction((tx) =>
        service.record(tx, alice, {
          key: 'k',
          action: 'save-configuration',
          request,
          storyId,
          configurationRevision: 2,
        }),
      ),
      written,
    );
  }
});
