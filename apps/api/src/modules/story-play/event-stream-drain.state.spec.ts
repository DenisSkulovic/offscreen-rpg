import { expect, test } from 'vitest';

import { EventStreamDrain } from './event-stream-drain.state.js';

test('API-65 the signal fires when the application begins to shut down, and not before', () => {
  const drain = new EventStreamDrain();
  const before = drain.signal.aborted;

  drain.beforeApplicationShutdown();

  expect(before).toBe(false);
  expect(drain.signal.aborted).toBe(true);
});
