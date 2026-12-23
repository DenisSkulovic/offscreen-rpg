import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ServiceUnavailableException } from '@nestjs/common';
import { AuthOperations } from './auth-operations.state.js';

test('API-58 admitted work answers its caller, a failure included', async () => {
  const operations = new AuthOperations();
  assert.equal(await operations.run(() => Promise.resolve('value')), 'value');
  const failure = new Error('failed');
  await assert.rejects(
    operations.run(() => Promise.reject(failure)),
    (error) => error === failure,
  );
});

test('API-58 once shutdown begins new work answers 503 and is never started', () => {
  const operations = new AuthOperations();
  operations.beforeApplicationShutdown();
  let calls = 0;
  assert.throws(
    () => operations.run(() => Promise.resolve((calls += 1))),
    ServiceUnavailableException,
  );
  assert.equal(calls, 0);
});

test('API-58 shutdown waits for every admitted operation, a failing one included', async () => {
  const operations = new AuthOperations();
  const gates: (() => void)[] = [];
  const gate = () => new Promise<void>((resolve) => gates.push(resolve));
  const first = operations.run(gate);
  const second = operations.run(async () => {
    await gate();
    throw new Error('failed');
  });
  second.catch(() => undefined);
  operations.beforeApplicationShutdown();
  let settled = false;
  const waiting = operations.settled().then(() => (settled = true));
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  await turn();
  gates[0]?.();
  await first;
  await turn();
  assert.equal(settled, false);
  gates[1]?.();
  await waiting;
  assert.equal(settled, true);
});
