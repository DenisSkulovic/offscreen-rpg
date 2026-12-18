import assert from 'node:assert/strict';
import { test } from 'node:test';

// Post-build check of the public surface through the package's own export map.

test('API-72 the app entry exposes exactly the server timeouts and createApp', async () => {
  const api = await import('@offscreen/api/app');
  assert.deepEqual(Object.keys(api).sort(), ['SERVER_TIMEOUTS', 'createApp']);
});

test('API-73 the config entry exposes exactly the five config readers', async () => {
  const api = await import('@offscreen/api/config');
  assert.deepEqual(Object.keys(api).sort(), [
    'readConfig',
    'readInspectionConfig',
    'readPreviewSubscriberUrl',
    'readStoryArchiveEnabled',
    'readStoryConfig',
  ]);
});
