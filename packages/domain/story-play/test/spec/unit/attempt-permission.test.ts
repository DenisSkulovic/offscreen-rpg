// Specification: when a running attempt must stop (SP-64, SP-131, SP-207). The rows are scripted.
import assert from 'node:assert/strict';
import { createStoryTransactionServices } from '@offscreen/stories';
import { it } from 'node:test';
import { storyAttempt } from '../../../src/db/tables/progression.js';
import { StoryAccessService } from '../../../src/story-access/story-access.service.js';
import { AttemptCancellation } from '../../../src/writing-a-passage/attempt-cancellation.state.js';
import { AttemptPermissionService } from '../../../src/writing-a-passage/attempt-permission.service.js';
import { AttemptRunRepository } from '../../../src/writing-a-passage/attempt-run.repository.js';
import {
  ATTEMPT,
  NOW,
  OPERATION,
  STORY,
  USER,
  memberRow,
  rowOf,
  serverOf,
} from './illustration-fixtures.js';

const { stories, participants } = createStoryTransactionServices();

const attempt = {
  attemptId: ATTEMPT,
  storyId: STORY,
  stepId: 'step',
  kind: 'opening',
  mode: 'scripted',
  actorId: USER,
  operationId: OPERATION,
  executionRef: 'run-1',
  startedAt: NOW,
  capMicrousd: 1,
} as const;

function permissionOver(state: string, asked: Date | null, canPlay: boolean) {
  const { db, statements } = serverOf({
    story_attempt: [
      rowOf(storyAttempt, {
        id: ATTEMPT,
        state,
        cancel_requested_at: asked?.toISOString() ?? null,
      }),
    ],
    story_member: [memberRow(canPlay)],
  });
  const attempts = new AttemptRunRepository(db, () => NOW);
  const access = new StoryAccessService(stories, participants);
  return {
    permission: new AttemptPermissionService(db, attempts, access),
    statements,
  };
}

it('SP-207 SP-64 a turn goes on only while its attempt runs, nobody asked to cancel it and its participant may play', async () => {
  for (const [state, asked, canPlay, stopped] of [
    ['running', null, true, false],
    ['failed', null, true, true],
    ['running', NOW, true, true],
    ['running', null, false, true],
  ] as const) {
    const { permission } = permissionOver(state, asked, canPlay);
    const cancellation = new AttemptCancellation(new AbortController().signal);
    await permission.stopIfWithdrawn(attempt, cancellation);
    assert.equal(cancellation.isCancelled, stopped);
    assert.equal(cancellation.signal.aborted, stopped);
  }
});

it('SP-64 a turn once stopped is not asked about again', async () => {
  const { permission, statements } = permissionOver('failed', null, true);
  const cancellation = new AttemptCancellation(new AbortController().signal);
  await permission.stopIfWithdrawn(attempt, cancellation);
  const { length } = statements;
  await permission.stopIfWithdrawn(attempt, cancellation);
  assert.equal(statements.length, length);
});

it('SP-50 the caller’s cancellation, before or during the turn, cancels it', () => {
  const outer = new AbortController();
  const during = new AttemptCancellation(outer.signal);
  assert.equal(during.isCancelled, false);
  outer.abort();
  assert.equal(during.isCancelled, true);
  assert.equal(new AttemptCancellation(outer.signal).isCancelled, true);
});
