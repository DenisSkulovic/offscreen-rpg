import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyMigrations,
  MigrationTargetError,
} from '../../src/migrations/migrate';

const base = {
  connectionString: 'postgresql://game_migrate:x@127.0.0.1:1/game',
  expectedDatabase: 'game',
  expectedRole: 'game_migrate',
};

// These refuse before any connection is attempted (port 1 would otherwise hang or fail differently).
for (const [name, override] of [
  [
    'non-postgres scheme',
    { connectionString: 'mysql://game_migrate:x@h/game' },
  ],
  ['unparseable URL', { connectionString: 'not a url' }],
  [
    'authority-changing option',
    {
      connectionString: `${base.connectionString}?options=-c%20role%3Dpostgres`,
    },
  ],
  [
    'role option',
    { connectionString: `${base.connectionString}?role=postgres` },
  ],
  ['URL role differs from expected role', { expectedRole: 'game_runtime' }],
  [
    'URL database differs from expected database',
    { expectedDatabase: 'other' },
  ],
] as const) {
  test(`refuses ${name} before connecting`, async () => {
    await assert.rejects(
      applyMigrations({ ...base, ...override }, '/nonexistent'),
      MigrationTargetError,
    );
  });
}
