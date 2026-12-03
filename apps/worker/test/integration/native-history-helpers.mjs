import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const requireFromWorker = createRequire(join(HERE, '../../package.json'));
const testingPkgPath = requireFromWorker.resolve('@temporalio/testing/package.json');
const requireFromTesting = createRequire(testingPkgPath);
const { temporal } = requireFromTesting('@temporalio/proto');

export const EVENT_ACTIVITY_COMPLETED = temporal.api.enums.v1.EventType.EVENT_TYPE_ACTIVITY_TASK_COMPLETED;
export const EVENT_ACTIVITY_STARTED = temporal.api.enums.v1.EventType.EVENT_TYPE_ACTIVITY_TASK_STARTED;
export const EVENT_ACTIVITY_SCHEDULED = temporal.api.enums.v1.EventType.EVENT_TYPE_ACTIVITY_TASK_SCHEDULED;
export const EVENT_ACTIVITY_FAILED = temporal.api.enums.v1.EventType.EVENT_TYPE_ACTIVITY_TASK_FAILED;
export const EVENT_ACTIVITY_TIMED_OUT = temporal.api.enums.v1.EventType.EVENT_TYPE_ACTIVITY_TASK_TIMED_OUT;
export const EVENT_ACTIVITY_CANCELED = temporal.api.enums.v1.EventType.EVENT_TYPE_ACTIVITY_TASK_CANCELED;

export function eventIdString(id) {
  if (id === undefined || id === null) return '';
  if (typeof id === 'object' && typeof id.toString === 'function') return id.toString();
  return String(id);
}

function readStartedAttempt(attrs) {
  if (!attrs || attrs.attempt === undefined || attrs.attempt === null) return null;
  const text = eventIdString(attrs.attempt);
  if (text === '' || text === '0') return 0;
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

function terminalAttrs(event) {
  return (
    event.activityTaskFailedEventAttributes ??
    event.activityTaskTimedOutEventAttributes ??
    event.activityTaskCanceledEventAttributes
  );
}

/**
 * @param {readonly object[]} events
 * @param {number} expectedAttempt physical attempt on ActivityTaskStarted
 * @param {string} [activityTypeName]
 */
export function assertActivityCompletionAttempt(events, expectedAttempt, activityTypeName = 'holdProbe') {
  const scheduled = events.filter(
    (event) =>
      event.eventType === EVENT_ACTIVITY_SCHEDULED &&
      event.activityTaskScheduledEventAttributes?.activityType?.name === activityTypeName,
  );
  assert.equal(scheduled.length, 1, `expected exactly one ${activityTypeName} ActivityTaskScheduled event`);

  const scheduledEvent = scheduled[0];
  const scheduledId = eventIdString(scheduledEvent.eventId);
  assert.notEqual(scheduledId, '', 'scheduled event missing eventId');

  const started = events.filter(
    (event) =>
      event.eventType === EVENT_ACTIVITY_STARTED &&
      eventIdString(event.activityTaskStartedEventAttributes?.scheduledEventId) === scheduledId,
  );
  assert.equal(started.length, 1, 'expected exactly one ActivityTaskStarted linked to the scheduled event');

  const startedEvent = started[0];
  const startedId = eventIdString(startedEvent.eventId);
  assert.notEqual(startedId, '', 'started event missing eventId');

  const startedAttempt = readStartedAttempt(startedEvent.activityTaskStartedEventAttributes);
  assert.notEqual(startedAttempt, null, 'started event missing attempt');
  assert.notEqual(startedAttempt, 0, 'started event attempt must not be 0');
  assert.equal(startedAttempt, expectedAttempt, 'ActivityTaskStarted attempt mismatch');

  const completed = events.filter(
    (event) =>
      event.eventType === EVENT_ACTIVITY_COMPLETED &&
      eventIdString(event.activityTaskCompletedEventAttributes?.scheduledEventId) === scheduledId &&
      eventIdString(event.activityTaskCompletedEventAttributes?.startedEventId) === startedId,
  );
  assert.equal(completed.length, 1, 'expected exactly one ActivityTaskCompleted linked to schedule and start');

  const terminal = events.filter((event) => {
    if (
      event.eventType !== EVENT_ACTIVITY_FAILED &&
      event.eventType !== EVENT_ACTIVITY_TIMED_OUT &&
      event.eventType !== EVENT_ACTIVITY_CANCELED
    ) {
      return false;
    }
    const attrs = terminalAttrs(event);
    return attrs && eventIdString(attrs.scheduledEventId) === scheduledId;
  });
  assert.equal(terminal.length, 0, 'unexpected terminal Activity event for the linked schedule');
}

export function synthHoldProbeChain({ scheduledId, startedId, completedId, attempt }) {
  return [
    {
      eventId: scheduledId,
      eventType: EVENT_ACTIVITY_SCHEDULED,
      activityTaskScheduledEventAttributes: {
        activityType: { name: 'holdProbe' },
      },
    },
    {
      eventId: startedId,
      eventType: EVENT_ACTIVITY_STARTED,
      activityTaskStartedEventAttributes: {
        scheduledEventId: scheduledId,
        attempt,
      },
    },
    {
      eventId: completedId,
      eventType: EVENT_ACTIVITY_COMPLETED,
      activityTaskCompletedEventAttributes: {
        scheduledEventId: scheduledId,
        startedEventId: startedId,
      },
    },
  ];
}