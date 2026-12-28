import { expect, test } from 'vitest';

import { databaseEnvSchema } from './database-config.schema.js';

const DATABASE_URL = 'postgresql://localhost/game';
const RANGES = [
  { name: 'DB_POOL_MAX', most: 100 },
  { name: 'DB_CONNECT_TIMEOUT_MS', most: 60_000 },
  { name: 'DB_STATEMENT_TIMEOUT_MS', most: 300_000 },
  { name: 'DB_IDLE_TRANSACTION_TIMEOUT_MS', most: 300_000 },
  { name: 'DB_TRANSACTION_TIMEOUT_MS', most: 300_000 },
] as const;
const WITHIN = RANGES.flatMap(({ name, most }) =>
  [1, most].map((value) => ({ name, value })),
);
const OUTSIDE = RANGES.flatMap(({ name, most }) =>
  ['0', String(most + 1), '', ' 5', '-1', '1.5', '1e1'].map((value) => ({
    name,
    value,
  })),
);

test.each([
  { url: 'postgres://localhost/game', accepted: true },
  { url: 'postgresql://localhost/game', accepted: true },
  { url: 'mysql://localhost/game', accepted: false },
  { url: 'postgresql:///game', accepted: false },
  { url: 'postgresql://localhost/', accepted: false },
  { url: 'postgresql://localhost', accepted: false },
])(
  'DB-2 the URL $url is accepted only when PostgreSQL with a host and a database: $accepted',
  ({ url, accepted }) => {
    const parsed = databaseEnvSchema.safeParse({ DATABASE_URL: url });

    expect(parsed.success).toBe(accepted);
  },
);

test.each(WITHIN)(
  'DB-1 DB-2 $name takes the whole number $value of its range',
  ({ name, value }) => {
    const parsed = databaseEnvSchema.safeParse({
      DATABASE_URL,
      [name]: String(value),
    });

    expect(parsed.data?.[name]).toBe(value);
  },
);

test.each(OUTSIDE)('DB-1 DB-2 $name refuses "$value"', ({ name, value }) => {
  const parsed = databaseEnvSchema.safeParse({
    DATABASE_URL,
    [name]: value,
  });

  expect(parsed.success).toBe(false);
});
