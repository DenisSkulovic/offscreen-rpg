import assert from 'node:assert/strict';
import { afterAll, test } from 'vitest';
import { Logger, Module, ServiceUnavailableException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  HealthCheckService,
  HealthIndicatorService,
  TerminusModule,
} from '@nestjs/terminus';
import type { Database } from '@offscreen/db';
import { stub } from '../../test/fixtures/stub.js';
import { AuthOperations } from '../modules/auth/auth-operations.state.js';
import { HealthController } from './health.controller.js';

// Terminus's own check decides the status and body of each answer; nothing listens.
@Module({ imports: [TerminusModule.forRoot({ logger: false })] })
class Probes {}
Logger.overrideLogger(false);
const app = await NestFactory.createApplicationContext(Probes);
afterAll(() => app.close());

function controllerFor(checkConnection: Database['checkConnection']) {
  const operations = new AuthOperations();
  const controller = new HealthController(
    app.get(HealthCheckService, { strict: false }),
    new HealthIndicatorService(),
    stub<Database>({ checkConnection }),
    operations,
  );
  return { controller, operations };
}

test('API-54 liveness answers from the process alone', () => {
  // The stubbed database refuses every member.
  const controller = new HealthController(
    stub<HealthCheckService>({}),
    stub<HealthIndicatorService>({}),
    stub<Database>({}),
    new AuthOperations(),
  );
  assert.deepEqual(controller.live(), { status: 'ok' });
});

test('API-55 readiness is not ready while the database check fails and ready once it passes', async () => {
  let reachable = false;
  const { controller } = controllerFor(() =>
    reachable
      ? Promise.resolve()
      : Promise.reject(new Error('SECRET-DATABASE')),
  );
  await assert.rejects(controller.ready(), (error) => {
    assert.ok(error instanceof ServiceUnavailableException);
    assert.partialDeepStrictEqual(error.getResponse(), {
      status: 'error',
      error: { database: { status: 'down' } },
    });
    assert.ok(!JSON.stringify(error.getResponse()).includes('SECRET'));
    return true;
  });
  reachable = true;
  assert.partialDeepStrictEqual(await controller.ready(), {
    status: 'ok',
    details: { database: { status: 'up' } },
  });
});

test('API-55 API-58 a probe is admitted work: awaited by shutdown, and refused once it begins', async () => {
  let calls = 0;
  let pass: () => void = () => undefined;
  const { controller, operations } = controllerFor(() => {
    calls += 1;
    return new Promise<void>((resolve) => (pass = resolve));
  });
  const probe = controller.ready();
  await new Promise((resolve) => setImmediate(resolve));
  operations.beforeApplicationShutdown();
  let settled = false;
  const waiting = operations.settled().then(() => (settled = true));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
  pass();
  await waiting;
  await probe;
  await assert.rejects(controller.ready(), ServiceUnavailableException);
  assert.equal(calls, 1);
});
