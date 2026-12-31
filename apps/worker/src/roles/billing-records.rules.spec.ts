import assert from 'node:assert/strict';
import { test } from 'vitest';
import { BILLING_MESSAGES } from './billing-records.rules.js';

test('WRK-36: the billing role declares its own messages, a return as news and the rest as trouble', () => {
  assert.deepEqual(
    [...BILLING_MESSAGES],
    [
      ['database connection error', 'error'],
      ['rabbitmq connection lost', 'error'],
      ['rabbitmq connection restored', 'info'],
      ['rabbitmq message rejected', 'error'],
      ['rabbitmq intake paused', 'error'],
      ['rabbitmq intake resumed', 'info'],
    ],
  );
});
