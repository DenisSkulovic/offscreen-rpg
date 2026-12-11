import { describe, it } from 'vitest';

// Display settings, observable only on a running server: moves to the built-server suite
// (test/server) when it is built, after AN-54.
describe('built server', () => {
  it.todo(
    'WEB-50 the first HTML of every page carries the signed-in person display settings as root settings',
  );
});
