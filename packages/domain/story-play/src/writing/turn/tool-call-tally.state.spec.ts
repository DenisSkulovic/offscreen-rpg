// Specification: what the tool calls of a turn count for, and whether its last submission was refused
// on its content (SP-46, SP-226).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { ToolCallTally } from './tool-call-tally.state.js';

it('SP-226 every call is counted, and as refused when its answer is recoverable or denied', () => {
  const tally = new ToolCallTally();
  for (const answer of [
    'ok',
    'recoverable',
    'denied',
    'failed',
    'cancelled',
    'unknown',
  ] as const) {
    tally.countAnswered('write_file', answer);
  }
  assert.deepEqual(tally.counts, { toolCalls: 6, refusedCalls: 2 });
  tally.countNeverRun('write_file');
  assert.deepEqual(tally.counts, { toolCalls: 7, refusedCalls: 3 });
});

it('SP-46 only a recoverable answer to submit leaves the turn ended on a refused submission', () => {
  const tally = new ToolCallTally();
  tally.countAnswered('write_file', 'recoverable');
  assert.equal(tally.endedOnRefusedSubmission, false);
  for (const answer of ['ok', 'denied', 'failed', 'unknown'] as const) {
    tally.countAnswered('submit', answer);
    assert.equal(tally.endedOnRefusedSubmission, false, answer);
  }
  tally.countAnswered('submit', 'recoverable');
  assert.equal(tally.endedOnRefusedSubmission, true);
});

it('SP-46 a submission that never ran was not refused on its content; another unrun call changes nothing', () => {
  const tally = new ToolCallTally();
  tally.countAnswered('submit', 'recoverable');
  tally.countNeverRun('write_file');
  assert.equal(tally.endedOnRefusedSubmission, true);
  tally.countNeverRun('submit');
  assert.equal(tally.endedOnRefusedSubmission, false);
});
