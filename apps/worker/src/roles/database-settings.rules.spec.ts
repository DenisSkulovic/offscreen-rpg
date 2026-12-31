import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ConfigurationError } from '../config/env.errors.js';
import { readDatabaseSettings } from './database-settings.rules.js';

test('WRK-2: a missing database setting is refused by its name', () => {
  assert.throws(
    () => readDatabaseSettings({}, 'worker-billing'),
    (error) =>
      error instanceof ConfigurationError &&
      error.message.includes('DATABASE_URL'),
  );
});

test.each(['worker-story-play', 'worker-billing'])(
  'WRK-44 WRK-108: the database settings carry the name %s of the role',
  (name) => {
    const read = readDatabaseSettings(
      { DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db' },
      name,
    );
    assert.equal(read.application_name, name);
  },
);
