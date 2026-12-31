import assert from 'node:assert/strict';
import { test } from 'vitest';
import { decideFailedDelivery, readAttempt } from './amqp-delivery.rules.js';

test('WRK-37: the first delivery is attempt 1, and a returned one counts on', () => {
  assert.equal(readAttempt(), 1);
  assert.equal(readAttempt({}), 1);
  assert.equal(readAttempt({ 'x-delivery-count': 3 }), 4);
  assert.equal(readAttempt({ 'x-delivery-count': '3' }), 1);
});

test('WRK-104 WRK-13: a unit that failed is retried until the sixth delivery, which is its last', () => {
  assert.deepEqual(decideFailedDelivery(5, false), {
    outcome: 'retried',
    drainStopped: false,
  });
  assert.deepEqual(decideFailedDelivery(6, false), {
    outcome: 'dead_lettered',
    drainStopped: false,
  });
});

test('WRK-107 WRK-21: a unit that a drain stopped is offered again, whatever its delivery', () => {
  assert.deepEqual(decideFailedDelivery(6, true), {
    outcome: 'retried',
    drainStopped: true,
  });
});
