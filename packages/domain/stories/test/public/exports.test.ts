import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import { createStorytellerServices } from '@offscreen/storyteller';
import * as root from '@offscreen/stories';
import * as db from '@offscreen/stories/db';
import * as schemas from '@offscreen/stories/schemas';
import { creation } from '../fixtures/scripted.js';

// Post-build check of the public surface through the package's own export map.

test('STY-1 STY-72 the root exposes exactly the factory, the two markers and the name of a story’s scope', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'AuthorityDenied',
    'StoryCreationRefused',
    'createStoryServices',
    'toStoryScope',
  ]);
});

test('STY-1 STY-27 the factory holds exactly the operations, and none of them adds a member', () => {
  const operations = Object.entries<object>({
    ...root.createStoryServices(),
  }).flatMap(([name, service]) =>
    Object.getOwnPropertyNames(Reflect.getPrototypeOf(service))
      .filter((method) => method !== 'constructor')
      .map((method) => `${name}.${method}`),
  );
  const published = [
    'captures.readForAdmission',
    'configurations.changeDirection',
    'configurations.save',
    'creation.create',
    'creation.createInTransaction',
    'erasure.eraseScope',
    'members.leaveShared',
    'members.listStoriesOf',
    'members.remove',
    'members.requireCurrent',
    'members.setCapabilities',
    'receipts.readCreation',
    'stories.listForMember',
    'stories.lockRoot',
    'stories.readConfigurationRevision',
    'stories.readLibraryId',
    'stories.readTitle',
  ];
  assert.deepEqual(
    published.filter((name) => !operations.includes(name)),
    [],
  );
  // Story Play checks a member while it holds the story, so no check locks the member's row.
});

test('STY-1 an operation with its own transaction opens it on the database it is given', async () => {
  const opened = new Error('opened');
  const db = { transaction: () => Promise.reject(opened) };
  const actor = { userId: 'a' };
  const id = '00000000-0000-4000-8000-000000000001';
  const target = { storyId: id, userId: 'b' };
  const services = root.createStoryServices();
  const calls = [
    services.configurations.save(db, actor, {
      storyId: id,
      expectedRevision: 1,
      key: 'k',
    }),
    services.members.leaveShared(db, target),
    services.members.remove(db, actor, target),
    services.members.setCapabilities(db, actor, {
      ...target,
      canAdmin: false,
      canRead: true,
      canPlay: true,
    }),
    services.creation.create(db, actor, creation),
  ];
  for (const call of calls) {
    await assert.rejects(call, opened);
  }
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
    'renameStorySchema',
    'renamedStorySchema',
    'storyTitleSchema',
  ]);
});

test('STY-25 AuthorityDenied is an error that is recognized by its class alone', () => {
  const error = new root.AuthorityDenied();
  assert.equal(error.name, 'AuthorityDenied');
  assert.ok(error instanceof Error);
  assert.deepEqual(Object.getOwnPropertySymbols(error), []);
});

test('STY-1 a pinned revision is read through the pins the host gives', async () => {
  const read = new Error('read through the given pins');
  const { pins } = createStorytellerServices();
  vi.spyOn(pins, 'readRevision').mockRejectedValue(read);
  const { captures } = root.createStoryServices(pins);
  const scripted = scriptedDatabase([
    {
      statement: 'from "story" where',
      answer: storedRows([
        storedRow(db.story, {
          current_configuration_revision: 3,
          managed_collection_id: 'l',
        }),
      ]),
    },
    {
      statement: 'from "story_configuration" where',
      answer: storedRows([
        storedRow(db.storyConfiguration, { direction: '"Begin."' }),
      ]),
    },
  ]);

  await assert.rejects(
    scripted.db.transaction((tx) => captures.readForAdmission(tx, 's')),
    read,
  );
});
