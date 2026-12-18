import assert from 'node:assert/strict';
import { test } from 'node:test';
import root from '@offscreen/stories';
import db from '@offscreen/stories/db';
import schemas from '@offscreen/stories/schemas';

// Post-build check of the public surface through the package's own export map. The package
// is CommonJS, so each default import is the whole module.

test('STY-1 the root exposes exactly the server operations and their two markers', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'AuthorityDenied',
    'StoryCreationRefused',
    'createStory',
    'createStoryInTransaction',
    'listMemberStories',
    'lockStoryRoot',
    'readCaptureForAdmission',
    'readCreation',
    'readCurrentParticipant',
    'readStoryLibraryId',
    'readStoryTitle',
    'removeMember',
    'requireCurrentParticipant',
    'saveConfiguration',
    'setCapabilities',
  ]);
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
    'CREATIVE_SETTINGS_LIMITS',
    'INVENTION_DOMAINS',
    'INVENTION_LEVELS',
    'INVENTION_PRESETS',
    'STORY_LIMITS',
    'STORY_LIST_LIMITS',
    'UNTITLED_STORY_TITLE',
    'creativeSettingsInputSchema',
    'expandPreset',
    'inventionSchema',
    'listStoriesQuerySchema',
    'memberStoryPageSchema',
    'memberStorySchema',
    'rank',
  ]);
});
