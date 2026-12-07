import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStoryRuntime } from '../dist/src/bootstrap/story-runtime.js';

const funded = {
  STORY_SYNTHETIC_FUNDING: 'enabled',
  STORY_SYNTHETIC_FUNDING_ACCOUNTS: '22222222-2222-4222-8222-222222222222',
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  MODELS_TRANSPORT: 'scripted',
};

test('startup refuses incompatible synthetic funding', async () => {
  for (const [over, message] of [
    [{ MODELS_TRANSPORT: 'live' }, /MODELS_TRANSPORT/],
    [{ MODELS_TRANSPORT: undefined }, /MODELS_TRANSPORT/],
    [{ OFFSCREEN_DEPLOYMENT: 'production' }, /OFFSCREEN_DEPLOYMENT/],
    // Valid in itself, but there are no story settings to fund.
    [{}, /requires story settings/],
  ])
    await assert.rejects(
      createStoryRuntime({ ...funded, ...over }, {}),
      message,
    );
  assert.deepEqual(await createStoryRuntime({}, {}), {});
});
