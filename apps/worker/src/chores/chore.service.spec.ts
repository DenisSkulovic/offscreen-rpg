import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ConfigurationError } from '../config/env.errors.js';
import { ChoreService } from './chore.service.js';
import type { ChoreReport } from './chore.types.js';

/** One run of a command whose opening or pass ends as given: its steps in order. */
async function run(
  given: { open?: Error; pass?: Error; report?: ChoreReport } = {},
) {
  const steps: unknown[] = [];
  const service = new ChoreService(
    () => ({
      shutdown: () => Promise.resolve(void steps.push('flushed')),
    }),
    () =>
      Promise.resolve({
        createLogger: () => ({
          warn: () => undefined,
          error: () => steps.push('recorded'),
          info: (...record: unknown[]) => steps.push(record),
        }),
        open: () =>
          given.open
            ? Promise.reject(given.open)
            : Promise.resolve({
                pass: () => {
                  steps.push('pass');
                  return given.pass
                    ? Promise.reject(given.pass)
                    : Promise.resolve(given.report);
                },
                close: () => Promise.resolve(void steps.push('closed')),
              }),
      }),
    (code) => steps.push(code),
  );
  await service.runCommand('clear-pictures', {});
  return steps;
}

test('WRK-99: a pass that ran is closed, flushed and exits 0', async () => {
  assert.deepEqual(await run(), ['pass', 'closed', 'flushed', 0]);
});

test('WRK-99: a pass that could not run exits 1, after what it opened is closed', async () => {
  assert.deepEqual(await run({ pass: new Error('database down') }), [
    'pass',
    'closed',
    'recorded',
    'flushed',
    1,
  ]);
  assert.deepEqual(await run({ open: new ConfigurationError('refused') }), [
    'recorded',
    'flushed',
    1,
  ]);
});

test.each([
  { late: false, code: 0 },
  { late: true, code: 1 },
])(
  'WRK-113: a pass that reports is recorded with its counts, and exits $code while late is $late',
  async ({ late, code }) => {
    const counts = { erased: 2, unfinished: 1, overdue: late ? 1 : 0 };

    assert.deepEqual(await run({ report: { counts, late } }), [
      'pass',
      'closed',
      [{ command: 'clear-pictures', ...counts }, 'worker command ended'],
      'flushed',
      code,
    ]);
  },
);
