// Specification: whether one job transaction told its consumer the job's end (MEX-44).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { JobNoticeState } from './job-notice.state.js';

it('MEX-44 a new transaction has told its consumer nothing', () => {
  assert.equal(new JobNoticeState().finished, false);
});
