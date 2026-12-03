import assert from 'node:assert/strict';
import test from 'node:test';
import { readWorkerConfig } from '../dist/config/env.schema.js';
import { Refusal, classify, createDiagnostics } from '../dist/diagnostics.js';

const CANARY = 'CANARY-sk-live-7f3a "}{\n$(rm -rf /)';

test('worker config defaults when unset', () => {
  assert.deepEqual(readWorkerConfig({}), {
    healthHost: '0.0.0.0',
    healthPort: 3003,
    role: 'inactive',
    startupTimeoutMs: 90_000,
    shutdownTimeoutMs: 35_000,
  });
});

test('worker config accepts explicit valid health host and port', () => {
  assert.deepEqual(readWorkerConfig({ WORKER_HEALTH_HOST: '127.0.0.1', WORKER_HEALTH_PORT: '4001' }), {
    healthHost: '127.0.0.1',
    healthPort: 4001,
    role: 'inactive',
    startupTimeoutMs: 90_000,
    shutdownTimeoutMs: 35_000,
  });
});

test('worker config accepts explicit valid role and lifecycle budgets', () => {
  assert.deepEqual(
    readWorkerConfig({
      WORKER_ROLE: 'inactive',
      WORKER_STARTUP_TIMEOUT_MS: '120000',
      WORKER_SHUTDOWN_TIMEOUT_MS: '45000',
    }),
    {
      healthHost: '0.0.0.0',
      healthPort: 3003,
      role: 'inactive',
      startupTimeoutMs: 120_000,
      shutdownTimeoutMs: 45_000,
    },
  );
});

test('lifecycle timeout boundaries are inclusive', () => {
  assert.deepEqual(
    readWorkerConfig({ WORKER_STARTUP_TIMEOUT_MS: '1000', WORKER_SHUTDOWN_TIMEOUT_MS: '1000' }).startupTimeoutMs,
    1000,
  );
  assert.deepEqual(
    readWorkerConfig({ WORKER_STARTUP_TIMEOUT_MS: '600000', WORKER_SHUTDOWN_TIMEOUT_MS: '600000' }).startupTimeoutMs,
    600_000,
  );
});

test('invalid role is refused without echoing values', () => {
  for (const role of ['active', 'probe', '', 'inactive ', CANARY]) {
    try {
      readWorkerConfig({ WORKER_ROLE: role, UNRELATED: CANARY });
      assert.fail(`expected refusal for role ${role}`);
    } catch (error) {
      assert.ok(error instanceof Refusal);
      assert.match(error.code, /^config-invalid/);
      assert.ok(!error.message.includes(CANARY));
      assert.ok(!JSON.stringify(error).includes(CANARY));
    }
  }
});

test('invalid lifecycle timeouts are refused without echoing values', () => {
  for (const value of ['0', '999', '600001', 'abc', '-1', '3.14', '', ' 5000']) {
    try {
      readWorkerConfig({ WORKER_STARTUP_TIMEOUT_MS: value, UNRELATED: CANARY });
      assert.fail(`expected refusal for startup timeout ${value}`);
    } catch (error) {
      assert.ok(error instanceof Refusal);
      assert.match(error.code, /^config-invalid/);
      assert.ok(!error.message.includes(CANARY));
      assert.ok(!JSON.stringify(error).includes(CANARY));
    }
  }
  for (const value of ['0', '999', '600001', 'abc', '-1', '3.14', '', ' 5000']) {
    try {
      readWorkerConfig({ WORKER_SHUTDOWN_TIMEOUT_MS: value, UNRELATED: CANARY });
      assert.fail(`expected refusal for shutdown timeout ${value}`);
    } catch (error) {
      assert.ok(error instanceof Refusal);
      assert.match(error.code, /^config-invalid/);
      assert.ok(!error.message.includes(CANARY));
      assert.ok(!JSON.stringify(error).includes(CANARY));
    }
  }
});

test('unrelated environment variables do not cause failure', () => {
  assert.doesNotThrow(() =>
    readWorkerConfig({
      OPENAI_API_KEY: CANARY,
      DATABASE_URL: CANARY,
      OTEL_EXPORTER_OTLP_ENDPOINT: CANARY,
    }),
  );
});

test('invalid ports are refused without echoing values', () => {
  for (const port of ['0', '70000', 'abc', '-1', '3.14']) {
    try {
      readWorkerConfig({ WORKER_HEALTH_PORT: port, UNRELATED: CANARY });
      assert.fail(`expected refusal for port ${port}`);
    } catch (error) {
      assert.ok(error instanceof Refusal);
      assert.match(error.code, /^config-invalid/);
      assert.ok(!error.message.includes(CANARY));
      assert.ok(!JSON.stringify(error).includes(CANARY));
    }
  }
});

test('empty health host is refused without echoing values', () => {
  try {
    readWorkerConfig({ WORKER_HEALTH_HOST: '', UNRELATED: CANARY });
    assert.fail('expected refusal');
  } catch (error) {
    assert.ok(error instanceof Refusal);
    assert.equal(error.code, 'config-invalid-worker-health-host');
    assert.ok(!error.message.includes(CANARY));
  }
});

test('temporal-probe requires all Temporal settings', () => {
  try {
    readWorkerConfig({ WORKER_ROLE: 'temporal-probe' });
    assert.fail('expected refusal');
  } catch (error) {
    assert.ok(error instanceof Refusal);
    assert.match(error.code, /^config-invalid/);
  }
  assert.throws(
    () => readWorkerConfig({ WORKER_ROLE: 'temporal-probe', TEMPORAL_ADDRESS: 'a:1', TEMPORAL_NAMESPACE: 'ns' }),
    Refusal,
  );
});

test('temporal-probe accepts dedicated task queue variants', () => {
  assert.equal(
    readWorkerConfig({
      WORKER_ROLE: 'temporal-probe',
      TEMPORAL_ADDRESS: '127.0.0.1:7233',
      TEMPORAL_NAMESPACE: 'default',
      TEMPORAL_TASK_QUEUE: 'offscreen-worker-probe',
    }).role,
    'temporal-probe',
  );
  assert.equal(
    readWorkerConfig({
      WORKER_ROLE: 'temporal-probe',
      TEMPORAL_ADDRESS: '127.0.0.1:7233',
      TEMPORAL_NAMESPACE: 'default',
      TEMPORAL_TASK_QUEUE: 'offscreen-worker-probe-lab',
    }).temporalTaskQueue,
    'offscreen-worker-probe-lab',
  );
});

test('arbitrary task queues are refused without echoing values', () => {
  for (const queue of ['other-queue', 'offscreen-worker', 'offscreen-worker-probe-', '', CANARY]) {
    try {
      readWorkerConfig({
        WORKER_ROLE: 'temporal-probe',
        TEMPORAL_ADDRESS: '127.0.0.1:7233',
        TEMPORAL_NAMESPACE: 'default',
        TEMPORAL_TASK_QUEUE: queue,
        UNRELATED: CANARY,
      });
      assert.fail(`expected refusal for queue ${queue}`);
    } catch (error) {
      assert.ok(error instanceof Refusal);
      assert.match(error.code, /^config-invalid/);
      assert.ok(!error.message.includes(CANARY));
    }
  }
});

test('inactive role ignores Temporal settings', () => {
  assert.deepEqual(
    readWorkerConfig({
      WORKER_ROLE: 'inactive',
      TEMPORAL_ADDRESS: CANARY,
      TEMPORAL_NAMESPACE: CANARY,
      TEMPORAL_TASK_QUEUE: CANARY,
    }),
    {
      healthHost: '0.0.0.0',
      healthPort: 3003,
      role: 'inactive',
      startupTimeoutMs: 90_000,
      shutdownTimeoutMs: 35_000,
    },
  );
});

test('diagnostics keep only allowlisted bounded fields; malicious canary never appears', () => {
  const lines = [];
  const diag = createDiagnostics({ write: (l) => lines.push(l), clock: () => 123456789012345678901n });
  diag.emit('failed', { code: CANARY, state: CANARY });
  diag.emit(CANARY, { code: classify(new Error(CANARY)) });
  const out = lines.join('');
  assert.ok(!out.includes('CANARY'), out);
  assert.ok(!out.includes('rm -rf'));
  for (const line of lines) {
    const parsed = JSON.parse(line);
    assert.match(parsed.generation, /^[0-9a-f-]{36}$/);
    assert.equal(parsed.ts, '123456789012345678901');
    assert.deepEqual(
      Object.keys(parsed).filter((k) => !['event', 'generation', 'ts', 'code', 'state'].includes(k)),
      [],
    );
  }
  assert.equal(lines.length, 2);
  assert.equal(classify(new Error(CANARY)), 'unclassified');
  assert.equal(classify(Object.assign(new Error('x'), { name: 'AbortError' })), 'aborted');
  assert.equal(classify(new Refusal(CANARY)), 'unclassified');
});