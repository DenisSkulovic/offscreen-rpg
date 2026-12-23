import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toUnitLogRecord } from './unit-record.mapper.js';

const IDENTITY = {
  role: 'story-play',
  system: 'temporal',
  source: 'story-play-queue',
  unitKind: 'publish',
  unitId: 'wf-1/run-1/7',
  attempt: 2,
};
const carried = {
  role: 'story-play',
  system: 'temporal',
  source: 'story-play-queue',
  unitId: 'wf-1/run-1/7',
  attempt: 2,
};

test('WRK-37: unit start and end records carry their level and fields', () => {
  const failed = {
    activity: 'publish',
    durationMs: 3,
    failureCode: 'story_play_activity_failed',
  };
  const written = [
    { activity: 'publish', event: 'started' as const },
    { activity: 'publish', event: 'completed' as const, durationMs: 1 },
    { activity: 'publish', event: 'cancelled' as const, durationMs: 2 },
    { ...failed, event: 'failed' as const },
  ].map((record) => toUnitLogRecord(record, IDENTITY));
  const info = (message: string, fields: object = {}) => ({
    level: 'info',
    message,
    fields: { activity: 'publish', ...fields, ...carried },
  });
  assert.deepEqual(written, [
    info('activity started'),
    info('activity completed', { durationMs: 1 }),
    info('activity cancelled', { durationMs: 2 }),
    {
      level: 'error',
      message: 'activity failed',
      fields: { ...failed, ...carried },
    },
  ]);
});

test('WRK-37: a unit that returned is recorded at info whatever its outcome fields', () => {
  const held = {
    activity: 'closeFinance',
    durationMs: 4,
    outcome: 'held',
    reason: 'open_incident',
  };
  const pass = { activity: 'reconcile', durationMs: 5, failed: 2, started: 0 };
  assert.deepEqual(
    [held, pass].map((fields) =>
      toUnitLogRecord({ ...fields, event: 'completed' }, IDENTITY),
    ),
    [held, pass].map((fields) => ({
      level: 'info',
      message: 'activity completed',
      fields: { ...fields, ...carried },
    })),
  );
});
