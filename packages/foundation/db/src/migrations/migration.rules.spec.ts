import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MigrationMeta } from 'drizzle-orm/migrator';

import { must } from '../../test/fixtures/must.js';
import { MigrationRefusedError } from './migration.errors.js';
import {
  assertAllowedUrl,
  assertExpectedIdentity,
  assertLedgerPrefix,
  assertOrderedHistory,
} from './migration.rules.js';

const entry = (when: number): MigrationMeta => ({
  sql: [],
  bps: true,
  folderMillis: when,
  hash: `hash-${String(when)}`,
});

function refusal(reason: string, entry?: number) {
  return (error: unknown) => {
    assert.ok(error instanceof MigrationRefusedError);
    assert.equal(error.reason, reason);
    assert.equal(error.entry, entry);
    return true;
  };
}

test('DB-22 a PostgreSQL URL may carry its TLS settings and application name', () => {
  for (const url of [
    'postgres://u@h/game',
    'postgresql://u@h/game',
    ...['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'application_name'].map(
      (name) => `postgresql://u@h/game?${name}=x`,
    ),
  ]) {
    assertAllowedUrl(url);
  }
  assert.throws(() => {
    assertAllowedUrl('postgresql://u@h/game?sslmode=require&host=other');
  }, refusal('url-option'));
});

test('DB-21 history timestamps are positive whole numbers that strictly increase', () => {
  assertOrderedHistory([]);
  assertOrderedHistory([entry(1), entry(2)]);
  for (const [history, at] of [
    [[entry(0)], 0],
    [[entry(1.5)], 0],
    [[entry(Number.MAX_SAFE_INTEGER + 1)], 0],
    [[entry(2), entry(2)], 1],
    [[entry(2), entry(1)], 1],
  ] as const) {
    assert.throws(
      () => {
        assertOrderedHistory(history);
      },
      refusal('history', at),
    );
  }
});

test('DB-23 DB-44 only the expected role on the expected writable database is accepted', () => {
  const target = {
    connectionString: 'postgresql://u@h/game',
    expectedDatabase: 'game',
    expectedRole: 'game_migrate',
  };
  const identity = {
    session_user: 'game_migrate',
    current_user: 'game_migrate',
    db: 'game',
    recovery: false,
  };
  assertExpectedIdentity(identity, target);
  for (const found of [
    undefined,
    { ...identity, session_user: 'postgres' },
    { ...identity, current_user: 'postgres' },
    { ...identity, db: 'other' },
    { ...identity, recovery: true },
  ]) {
    assert.throws(() => {
      assertExpectedIdentity(found, target);
    }, refusal('identity'));
  }
});

// Implementation test of the ledger comparison; DB-26 itself is proved against PostgreSQL.
test('DB-26 the ledger must be an exact prefix of the history', () => {
  const history = [entry(1), entry(2)];
  const rows = history.map((m) => ({
    hash: m.hash,
    created_at: String(m.folderMillis),
  }));
  assertLedgerPrefix(history, []);
  assertLedgerPrefix(history, rows.slice(0, 1));
  assertLedgerPrefix(history, rows);
  assert.throws(
    () => {
      assertLedgerPrefix(history, [...rows, must(rows[0])]);
    },
    refusal('ledger-mismatch', 2),
  );
  assert.throws(
    () => {
      assertLedgerPrefix(history, [{ ...must(rows[0]), hash: 'x' }]);
    },
    refusal('ledger-mismatch', 0),
  );
  assert.throws(
    () => {
      assertLedgerPrefix(history, [
        must(rows[0]),
        { ...must(rows[1]), created_at: null },
      ]);
    },
    refusal('ledger-mismatch', 1),
  );
  assert.throws(
    () => {
      assertLedgerPrefix(history, [must(rows[1])]);
    },
    refusal('ledger-mismatch', 0),
  );
});
