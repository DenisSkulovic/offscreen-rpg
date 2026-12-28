// Specification: whether one job transaction told its consumer the job's end (IMJ-49).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { JobNoticeState } from './job-notice.state.js';

it('IMJ-49 a new transaction has told its consumer nothing', () => {
  assert.equal(new JobNoticeState().finished, false);
});
