// Specification: each line of the package as the application's logger gets it (MEX-208), and a line
// that cannot be written (MEX-209).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  recordingLogger,
  throwingLogger,
} from '../../test/fixtures/call-world.js';
import { CallLogClient } from './call-log.client.js';

const call = { operationId: 'op-1', ordinal: 2 };
const route = { source: 'llm', provider: 'openrouter', item: 'model-a' };

/** Every line of the package, written once. */
function writeAll(log: CallLogClient) {
  log.inputRefused(call, 'why it was refused');
  log.severalProviderIds(call, 'a-1', ['gen-1', 'gen-2']);
  log.accountRefused('key_rejected');
  log.earlyIdNotRecorded('a-1');
  log.settlementWarned('a-1', { costUsd: '0.5', effectId: null }, ['overrun']);
  log.routeNotAllocated({ ...call, route });
  log.correction('a-1', 'what was wrong');
}

it('MEX-208 MEX-100 MEX-108 MEX-128 MEX-169 MEX-191 MEX-216 each line is a fixed message with its values in fields', () => {
  const logger = recordingLogger();
  writeAll(new CallLogClient(logger));
  assert.deepEqual(logger.error.mock.calls, [
    [call, 'why it was refused'],
    [{ reason: 'key_rejected' }, 'model call refused for the supplier account'],
    [{ usageAttemptId: 'a-1' }, 'model call early provider id not recorded'],
    [
      { ...call, ...route },
      'model call route is not an allocation of its operation',
    ],
  ]);
  assert.deepEqual(logger.warn.mock.calls, [
    [
      { ...call, usageAttemptId: 'a-1', effectIds: ['gen-1', 'gen-2'] },
      'model call reply named several provider ids',
    ],
    [
      {
        usageAttemptId: 'a-1',
        warnings: ['overrun'],
        costUsd: '0.5',
        effectId: null,
      },
      'usage warned of a model call settlement',
    ],
    [{ usageAttemptId: 'a-1' }, 'what was wrong'],
  ]);
});

it('MEX-209 a line the logger cannot write is lost and nothing is thrown', () => {
  const logger = throwingLogger();
  writeAll(new CallLogClient(logger));
  assert.equal(logger.error.mock.calls.length, 4);
  assert.equal(logger.warn.mock.calls.length, 3);
});
