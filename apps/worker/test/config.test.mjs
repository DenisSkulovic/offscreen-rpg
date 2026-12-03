import assert from 'node:assert/strict';
import test from 'node:test';
import { readWorkerConfig } from '../dist/config/env.schema.js';
import { Refusal, classify, createDiagnostics } from '../dist/diagnostics.js';

const CANARY = 'CANARY-sk-live-7f3a "}{\n$(rm -rf /)';

test('worker config defaults when unset', () => {
  assert.deepEqual(readWorkerConfig({}), { healthHost: '0.0.0.0', healthPort: 3003 });
});

test('worker config accepts explicit valid health host and port', () => {
  assert.deepEqual(readWorkerConfig({ WORKER_HEALTH_HOST: '127.0.0.1', WORKER_HEALTH_PORT: '4001' }), {
    healthHost: '127.0.0.1',
    healthPort: 4001,
  });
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