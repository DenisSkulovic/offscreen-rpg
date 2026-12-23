import assert from 'node:assert/strict';
import { test } from 'node:test';
import root from '@offscreen/stories';
import db from '@offscreen/stories/db';
import schemas from '@offscreen/stories/schemas';

// Post-build check of the public surface through the package's own export map. The package
// is CommonJS, so each default import is the whole module.

test('STY-1 the root exposes exactly the two factories and the two markers', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'AuthorityDenied',
    'StoryCreationRefused',
    'createStoryServices',
    'createStoryTransactionServices',
  ]);
});

test('STY-1 the factories hold exactly the operations', async () => {
  const operations = (services) =>
    Object.entries(services)
      .flatMap(([name, service]) =>
        Object.getOwnPropertyNames(Object.getPrototypeOf(service))
          .filter((method) => method !== 'constructor')
          .map((method) => `${name}.${method}`),
      )
      .sort();
  const inTransaction = [
    'captures.readForAdmission',
    'creation.createInTransaction',
    'members.readCurrent',
    'members.requireCurrent',
    'receipts.readCreation',
    'stories.listForMember',
    'stories.lockRoot',
    'stories.readLibraryId',
    'stories.readTitle',
  ];
  const own = [
    'configurations.save',
    'creation.create',
    'members.remove',
    'members.setCapabilities',
  ];
  const published = (services) =>
    operations(services).filter((name) =>
      [...inTransaction, ...own].includes(name),
    );
  const joining = root.createStoryTransactionServices();
  assert.deepEqual(
    inTransaction.filter((name) => !operations(joining).includes(name)),
    [],
  );
  // Without a database an operation that opens its own transaction is refused.
  const storyId = '00000000-0000-4000-8000-000000000001';
  await assert.rejects(
    joining.members.remove({ userId: 'a' }, { storyId, userId: 'b' }),
    /join the caller's transaction/,
  );
  assert.deepEqual(
    published(root.createStoryServices({})),
    [...inTransaction, ...own].sort(),
  );
});

test('STY-2 ./db exposes exactly the five tables and four constants', () => {
  assert.deepEqual(Object.keys(db).sort(), [
    'MAX_DIRECTION_UNITS',
    'MAX_ENCODED_DIRECTION_CHARS',
    'RECEIPT_ACTIONS',
    'STORY_LIFECYCLES',
    'story',
    'storyConfiguration',
    'storyConfigurationReference',
    'storyMember',
    'storyReceipt',
  ]);
});

test('STY-3 ./schemas exposes exactly the browser-safe definitions', () => {
  assert.deepEqual(Object.keys(schemas).sort(), [
    'STORY_LIMITS',
    'STORY_LIST_LIMITS',
    'UNTITLED_STORY_TITLE',
    'listStoriesQuerySchema',
    'memberStoryPageSchema',
    'memberStorySchema',
  ]);
});
