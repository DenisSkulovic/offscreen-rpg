import server from '@offscreen/config/vitest/server';
import { mergeConfig } from 'vitest/config';

// Better Auth skips its origin checks when it sees a test environment (AN-9, AN-30), and Vitest
// declares one. Empty, both variables say nothing, as where the application runs.
export default mergeConfig(server, {
  test: { env: { NODE_ENV: '', TEST: '' } },
});
