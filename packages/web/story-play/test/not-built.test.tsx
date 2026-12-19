import { describe, it } from 'vitest';

// Statements whose provider fields or screen states do not exist yet.
describe('not built', () => {
  it.todo('SPW-18 taking longer than expected is its own state');
  it.todo('SPW-39 a past passage is shown with what it was published with');
  it.todo(
    'SPW-28 the journal shows each passage with its options (the passage list carries a preview only)',
  );
});
