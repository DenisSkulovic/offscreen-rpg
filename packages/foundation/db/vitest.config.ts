import { fileURLToPath } from 'node:url';

import server from '@offscreen/config/vitest/server';
import { defineConfig, mergeConfig } from 'vitest/config';

// This package's tests make their databases from a history of their own (DB-75).
const HISTORY = fileURLToPath(
  new URL('test/fixtures/test-database', import.meta.url),
);

export default mergeConfig(
  server,
  defineConfig({ test: { env: { DB_TEST_MIGRATIONS: HISTORY } } }),
);
