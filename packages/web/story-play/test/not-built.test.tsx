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
  it.todo(
    'SPW-11 a record written under another session incarnation does not block this one',
  );
  it.todo(
    'SPW-14 the unknown-outcome notice states no lifetime the server did not send',
  );
  it.todo('SPW-18 taking longer than expected is its own state');
  it.todo('SPW-19 an uncertain charge is its own state, not "waiting"');
  it.todo(
    'SPW-21 live writing not available and daily steps used up are named, with when to continue',
  );
  it.todo('SPW-22 offline is shown apart from a lost progress stream');
  it.todo('SPW-26 keeps reading the story while it is held and hints are lost');
  it.todo(
    'SPW-27 the Read new passage notice appears only when the reader is elsewhere on the page',
  );
  it.todo('SPW-30 returning from the passage keeps the journal place');
  it.todo(
    'SPW-34 notices and a failed refresh are announced; received is never announced as settled',
  );
  it.todo('SPW-39 a past passage is shown with what it was published with');
});
