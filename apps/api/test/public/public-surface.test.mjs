import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as app from '@offscreen/api/app';
import * as config from '@offscreen/api/config';

// Post-build check of the public surface through the package's own export map.

test('API-72 the app entry exposes exactly the server timeouts and createApp', () => {
  assert.deepEqual(Object.keys(app).sort(), ['SERVER_TIMEOUTS', 'createApp']);
});

test('API-73 the config entry exposes exactly the four config readers', () => {
  assert.deepEqual(Object.keys(config).sort(), [
    'readConfig',
    'readInspectionConfig',
    'readPreviewSubscriberUrl',
    'readStoryConfig',
  ]);
});
