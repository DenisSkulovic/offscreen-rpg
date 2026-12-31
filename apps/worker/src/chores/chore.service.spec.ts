import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ConfigurationError } from '../config/env.errors.js';
import { ChoreService } from './chore.service.js';

/** One run of a command whose opening or pass ends as given: its steps in order. */
async function run(given: { open?: Error; pass?: Error } = {}) {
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
        }),
        open: () =>
          given.open
            ? Promise.reject(given.open)
            : Promise.resolve({
                pass: () => {
                  steps.push('pass');
                  return given.pass
                    ? Promise.reject(given.pass)
                    : Promise.resolve();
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
