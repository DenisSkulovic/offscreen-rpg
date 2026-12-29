import assert from 'node:assert/strict';
import { test } from 'vitest';
import { STORY_ENV } from '../../test/fixtures/host-story-env.js';
import { findRefusedSettings } from './refused-settings.rules.js';

const VALID = {
  DATABASE_URL: 'postgresql://game_runtime:x@127.0.0.1:1/game',
  APP_ORIGIN: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'refused-settings-placeholder-secret-1234',
  GITHUB_CLIENT_ID: 'test',
  GITHUB_CLIENT_SECRET: 'test',
};
const VALID_STORY = {
  ...VALID,
  ...STORY_ENV,
  OFFSCREEN_DEPLOYMENT: 'development-poc',
};

test('API-95 valid settings, with and without those of the story routes, are not named', () => {
  assert.deepEqual(findRefusedSettings(VALID), []);
  assert.deepEqual(findRefusedSettings(VALID_STORY), []);
});

test('API-95 a setting that two readers refuse is named once', () => {
  assert.deepEqual(
    findRefusedSettings({ ...VALID_STORY, REDIS_URL: 'not-a-url' }),
    ['REDIS_URL'],
  );
});

test('API-95 scripted answers outside development are named beside another wrong story setting', () => {
  assert.deepEqual(
    findRefusedSettings({
      ...VALID_STORY,
      OFFSCREEN_DEPLOYMENT: undefined,
      STARTER_CONTENT_DIR: undefined,
    }),
    ['STARTER_CONTENT_DIR', 'WRITER_ROUTES', 'OFFSCREEN_DEPLOYMENT'],
  );
});

test.each([
  [
    'a parameter of the database address',
    { DATABASE_URL: `${VALID.DATABASE_URL}?SECRET_CANARY=1` },
    ['DATABASE_URL'],
  ],
  [
    'a field inside the writer routes',
    { WRITER_ROUTES: JSON.stringify({ SECRET_CANARY: 1, scripted: 1 }) },
    ['WRITER_ROUTES'],
  ],
  [
    'text that looks like a name',
    { API_PORT: 'SECRET_CANARY', OFFSCREEN_DOCUMENT_ROOT: 'SECRET_CANARY' },
    ['OFFSCREEN_DOCUMENT_ROOT', 'API_PORT'],
  ],
])('API-95 %s is never taken for a setting', (_, change, names) => {
  assert.deepEqual(findRefusedSettings({ ...VALID_STORY, ...change }), names);
});
