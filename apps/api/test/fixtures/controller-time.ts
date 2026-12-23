// Mocked time for a developer stream's heartbeat, which sleeps through `node:timers/promises`: its
// named import follows the mock only after a sync.
import { syncBuiltinESMExports } from 'node:module';
import type { TestContext } from 'node:test';

export function mockedTime(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.timers.reset();
    syncBuiltinESMExports();
  });
}
