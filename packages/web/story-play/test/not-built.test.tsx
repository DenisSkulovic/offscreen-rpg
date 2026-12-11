import { describe, it } from 'vitest';

// Statements whose provider fields or screen states do not exist yet.
// Each becomes a specification test in the conformance issue.
describe('not built', () => {
  it.todo('SPW-1 shows the passage title when the publication has one');
  it.todo(
    'SPW-3 a passage without options offers to read on, sent once like a choice',
  );
  it.todo(
    'SPW-41 an ended story shows its ending with no option and no read on',
  );
  it.todo('SPW-18 taking longer than expected is its own state');
  it.todo('SPW-19 an uncertain charge is its own state, not "waiting"');
  it.todo(
    'SPW-21 live writing not available and daily steps used up are named, with when to continue',
  );
  it.todo('SPW-32 shows why the opening is blocked');
  it.todo('SPW-39 a past passage is shown with what it was published with');
});
