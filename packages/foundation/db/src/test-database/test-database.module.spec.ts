import { expect, test, vi } from 'vitest';

import { createTestDatabase } from './test-database.module.js';

/** Nothing listens here: a call that connects fails for that, not for the history. */
const NO_SERVER = 'postgres://postgres:x@127.0.0.1:1/postgres';

test.each([{ value: undefined }, { value: '' }])(
  'DB-75 the history named $value is refused before connecting, with the command that starts the services',
  async ({ value }) => {
    vi.stubEnv('DB_TEST_ADMIN_URL', NO_SERVER);
    vi.stubEnv('DB_TEST_MIGRATIONS', value);

    const creating = createTestDatabase();

    await expect(creating).rejects.toThrow(
      /DB_TEST_MIGRATIONS is not set.*scripts\/test-services\.sh start/,
    );
  },
);
