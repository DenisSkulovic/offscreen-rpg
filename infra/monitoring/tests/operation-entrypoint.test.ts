import assert from 'node:assert/strict';

import { beforeEach, test, vi } from 'vitest';

import { runTrackedEntrypoint } from '../operation-entrypoint.ts';
import { recordingOptions } from './operation-writer.fixture.ts';

beforeEach(() => {
  vi.stubEnv('OFFSCREEN_MONITOR_OPERATION_ID', undefined);
});

test.each([
  [{ exitCode: 0 }, 'end', 'success'],
  [{ exitCode: 2, refused: true }, 'failure', 'refused'],
  [{ exitCode: 130 }, 'failure', 'cancelled'],
  [{ exitCode: 1 }, 'failure', 'failure'],
])('REC-29 the outcome %o is recorded as %s, %s', (outcome, event, result) => {
  const { options, records } = recordingOptions();
  assert.equal(
    runTrackedEntrypoint('safe.op', () => outcome, options),
    outcome,
  );
  const last = records().at(-1)?.operation;
  assert.deepEqual([last?.event, last?.result], [event, result]);
});

test('REC-29 a command that throws is recorded as a failure, and its error reaches the caller', () => {
  const { options, records } = recordingOptions();
  assert.throws(
    () =>
      runTrackedEntrypoint(
        'safe.op',
        () => {
          throw new Error('broken');
        },
        options,
      ),
    /broken/,
  );
  assert.equal(records().at(-1)?.operation.result, 'failure');
});

test('REC-28 an operation inside another names it as its parent', () => {
  const { options, records } = recordingOptions();
  const done = () => ({ exitCode: 0 });
  runTrackedEntrypoint(
    'outer.op',
    () => runTrackedEntrypoint('inner.op', done, options),
    options,
  );
  runTrackedEntrypoint('next.op', done, options);
  const starts = records()
    .map((record) => record.operation)
    .filter((operation) => operation.event === 'start');
  assert.deepEqual(
    starts.map((operation) => operation.parentOperationId),
    [undefined, starts[0]?.operationId, undefined],
  );
});

test('REC-31 a blank installation name in the environment does not fail the command', () => {
  vi.stubEnv('OFFSCREEN_MONITOR_INSTALLATION_ID', '');
  const { options, records } = recordingOptions();
  const { installationId: _, ...unnamed } = options;
  runTrackedEntrypoint('safe.op', () => ({ exitCode: 0 }), unnamed);
  assert.equal(
    records()[0]?.scopeId,
    'offscreen-operation-writer:boot-abc:host',
  );
});
