import type { MigrationMeta } from 'drizzle-orm/migrator';
import { expect, test, vi } from 'vitest';

import { refusal } from '../../test/fixtures/refusal.js';
import {
  assertAllowedUrl,
  assertExpectedIdentity,
  assertLedgerPrefix,
  assertOrderedHistory,
} from './migration.rules.js';

const TARGET = {
  connectionString: 'postgresql://u@h/game',
  expectedDatabase: 'game',
  expectedRole: 'game_migrate',
};
const IDENTITY = {
  session_user: 'game_migrate',
  current_user: 'game_migrate',
  db: 'game',
  recovery: false,
};
const FIRST = { hash: 'hash-1', created_at: '1' };
const SECOND = { hash: 'hash-2', created_at: '2' };

function makeEntry(when: number): MigrationMeta {
  return {
    sql: [],
    bps: true,
    folderMillis: when,
    hash: `hash-${String(when)}`,
  };
}

test.each([
  { url: 'postgres://u@h/game' },
  { url: 'postgresql://u@h/game' },
  { url: 'postgresql://u@h/game?sslmode=x' },
  { url: 'postgresql://u@h/game?sslrootcert=x' },
  { url: 'postgresql://u@h/game?sslcert=x' },
  { url: 'postgresql://u@h/game?sslkey=x' },
  { url: 'postgresql://u@h/game?application_name=x' },
])(
  'DB-22 the URL $url, plain or with TLS settings or an application name, is allowed',
  ({ url }) => {
    const checking = () => {
      assertAllowedUrl(url);
    };

    expect(checking).not.toThrow();
  },
);

test('DB-22 a URL with another parameter is refused', () => {
  const url = 'postgresql://u@h/game?sslmode=require&host=other';

  const checking = () => {
    assertAllowedUrl(url);
  };

  expect(checking).toThrow(refusal('url-option'));
});

test.each([{ whens: [] }, { whens: [1, 2] }])(
  'DB-21 the timestamps $whens strictly increase and are accepted',
  ({ whens }) => {
    const checking = () => {
      assertOrderedHistory(whens.map(makeEntry));
    };

    expect(checking).not.toThrow();
  },
);

test.each([
  { whens: [0], at: 0 },
  { whens: [1.5], at: 0 },
  { whens: [Number.MAX_SAFE_INTEGER + 1], at: 0 },
  { whens: [2, 2], at: 1 },
  { whens: [2, 1], at: 1 },
])(
  'DB-21 the timestamps $whens, not positive whole numbers that increase, are refused',
  ({ whens, at }) => {
    const checking = () => {
      assertOrderedHistory(whens.map(makeEntry));
    };

    expect(checking).toThrow(refusal('history', at));
  },
);

test('DB-23 DB-44 the expected role on the expected writable database is accepted', () => {
  const checking = () => {
    assertExpectedIdentity(IDENTITY, TARGET);
  };

  expect(checking).not.toThrow();
});

test.each([
  { name: 'no identity', found: undefined },
  {
    name: 'another session user',
    found: { ...IDENTITY, session_user: 'postgres' },
  },
  {
    name: 'another current user',
    found: { ...IDENTITY, current_user: 'postgres' },
  },
  { name: 'another database', found: { ...IDENTITY, db: 'other' } },
  { name: 'a server in recovery', found: { ...IDENTITY, recovery: true } },
])('DB-23 DB-44 $name is refused', ({ found }) => {
  const checking = () => {
    assertExpectedIdentity(found, TARGET);
  };

  expect(checking).toThrow(refusal('identity'));
});

// Implementation test of the ledger comparison; DB-26 itself is proved against PostgreSQL.
test.each([
  { name: 'empty', ledger: [] },
  { name: 'partial', ledger: [FIRST] },
  { name: 'full', ledger: [FIRST, SECOND] },
])('DB-26 a $name exact prefix of the history is accepted', ({ ledger }) => {
  const history = [makeEntry(1), makeEntry(2)];

  const check = vi.fn(assertLedgerPrefix);

  check(history, ledger);

  expect(check).toHaveReturnedWith(0);
});

test.each([
  { name: 'one entry', further: [{ hash: 'hash-3', created_at: '3' }], by: 1 },
  {
    name: 'two entries',
    further: [
      { hash: 'hash-3', created_at: '3' },
      { hash: 'hash-4', created_at: '4' },
    ],
    by: 2,
  },
])(
  'DB-29 a ledger holding the whole history and then $name is ahead by $by',
  ({ further, by }) => {
    const history = [makeEntry(1), makeEntry(2)];

    const check = vi.fn(assertLedgerPrefix);

    check(history, [FIRST, SECOND, ...further]);

    expect(check).toHaveReturnedWith(by);
  },
);

test.each([
  {
    name: 'longer than a history it differs from',
    ledger: [FIRST, { ...SECOND, hash: 'x' }, SECOND],
    at: 1,
  },
  {
    name: 'longer, with a gap where the history has its second entry',
    ledger: [FIRST, { hash: 'hash-3', created_at: '3' }, SECOND],
    at: 1,
  },
  { name: 'of another hash', ledger: [{ ...FIRST, hash: 'x' }], at: 0 },
  {
    name: 'without a timestamp',
    ledger: [FIRST, { ...SECOND, created_at: null }],
    at: 1,
  },
  { name: 'out of order', ledger: [SECOND], at: 0 },
])('DB-26 a ledger $name is refused', ({ ledger, at }) => {
  const history = [makeEntry(1), makeEntry(2)];

  const checking = () => {
    assertLedgerPrefix(history, ledger);
  };

  expect(checking).toThrow(refusal('ledger-mismatch', at));
});

test('DB-26 a ledger with entries is refused when the history has none', () => {
  const checking = () => {
    assertLedgerPrefix([], [FIRST]);
  };

  expect(checking).toThrow(refusal('ledger-mismatch', 0));
});
