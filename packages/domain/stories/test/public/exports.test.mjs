import assert from 'node:assert/strict';
import { test } from 'node:test';
import root from '@offscreen/stories';
import db from '@offscreen/stories/db';
import schemas from '@offscreen/stories/schemas';

// Post-build check of the public surface through the package's own export map. The package
// is CommonJS, so each default import is the whole module.

test('STY-1 the root exposes exactly the factory and the two markers', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'AuthorityDenied',
    'StoryCreationRefused',
    'createStoryServices',
  ]);
});

test('STY-1 the factory holds exactly the operations', () => {
  const operations = Object.entries(root.createStoryServices()).flatMap(
    ([name, service]) =>
      Object.getOwnPropertyNames(Object.getPrototypeOf(service))
        .filter((method) => method !== 'constructor')
        .map((method) => `${name}.${method}`),
  );
  const published = [
    'captures.readForAdmission',
    'configurations.save',
    'creation.create',
    'creation.createInTransaction',
    'members.remove',
    'members.requireCurrent',
    'members.requireCurrentLocked',
    'members.setCapabilities',
    'receipts.readCreation',
    'stories.listForMember',
    'stories.lockRoot',
    'stories.readLibraryId',
    'stories.readTitle',
  ];
  assert.deepEqual(
    published.filter((name) => !operations.includes(name)),
    [],
  );
});

test('STY-1 an operation with its own transaction opens it on the database it is given', async () => {
  const opened = { kind: 'opened' };
  const db = { transaction: async () => opened };
  const actor = { userId: 'a' };
  const id = '00000000-0000-4000-8000-000000000001';
  const target = { storyId: id, userId: 'b' };
  const services = root.createStoryServices();
  const results = [
    await services.configurations.save(db, actor, {
      storyId: id,
      expectedRevision: 1,
      key: 'k',
      direction: 'd',
      references: [],
    }),
    await services.members.remove(db, actor, target),
    await services.members.setCapabilities(db, actor, {
      ...target,
      canAdmin: false,
      canRead: true,
      canPlay: true,
    }),
    await services.creation.create(db, actor, {}),
  ];
  assert.deepEqual(results, [opened, opened, opened, opened]);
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

test('STY-25 AuthorityDenied is an error that carries the marker Agents reads', () => {
  const error = new root.AuthorityDenied();
  assert.equal(error.name, 'AuthorityDenied');
  assert.ok(error instanceof Error);
  assert.equal(error[Symbol.for('offscreen.authority-denied')], true);
});
