import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  EVENT_ACTIVITY_COMPLETED,
  EVENT_ACTIVITY_STARTED,
  assertActivityCompletionAttempt,
  synthHoldProbeChain,
} from './native-history-helpers.mjs';

describe('assertActivityCompletionAttempt synthetic history', () => {
  test('valid attempt 1 passes', () => {
    const events = synthHoldProbeChain({ scheduledId: '5', startedId: '6', completedId: '7', attempt: 1 });
    assertActivityCompletionAttempt(events, 1);
  });

  test('valid attempt 2 passes when expectedAttempt is 2', () => {
    const events = synthHoldProbeChain({ scheduledId: '10', startedId: '11', completedId: '12', attempt: 2 });
    assertActivityCompletionAttempt(events, 2);
  });

  test('valid attempt 2 fails when expectedAttempt is 1', () => {
    const events = synthHoldProbeChain({ scheduledId: '10', startedId: '11', completedId: '12', attempt: 2 });
    assert.throws(() => assertActivityCompletionAttempt(events, 1), /attempt mismatch/);
  });

  test('missing Started event fails', () => {
    const events = synthHoldProbeChain({ scheduledId: '5', startedId: '6', completedId: '7', attempt: 1 }).filter(
      (e) => e.eventType !== EVENT_ACTIVITY_STARTED,
    );
    assert.throws(() => assertActivityCompletionAttempt(events, 1), /ActivityTaskStarted/);
  });

  test('missing or zero attempt fails', () => {
    const events = synthHoldProbeChain({ scheduledId: '5', startedId: '6', completedId: '7', attempt: 1 });
    delete events[1].activityTaskStartedEventAttributes.attempt;
    assert.throws(() => assertActivityCompletionAttempt(events, 1), /missing attempt/);
    events[1].activityTaskStartedEventAttributes.attempt = 0;
    assert.throws(() => assertActivityCompletionAttempt(events, 1), /must not be 0/);
  });

  test('incorrect completion event linkage fails', () => {
    const events = synthHoldProbeChain({ scheduledId: '5', startedId: '6', completedId: '7', attempt: 1 });
    events[2].activityTaskCompletedEventAttributes.startedEventId = '99';
    assert.throws(() => assertActivityCompletionAttempt(events, 1), /ActivityTaskCompleted/);
  });
});