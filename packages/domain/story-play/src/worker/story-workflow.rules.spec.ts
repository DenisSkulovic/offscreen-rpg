// Specification: one Workflow per attempt, found again by the attempt's id (SP-204).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { storyAttemptWorkflowId } from './story-workflow.rules.js';

it('SP-204 an attempt’s Workflow is named by the attempt alone', () => {
  assert.equal(storyAttemptWorkflowId('a1'), 'story-attempt-a1');
});
