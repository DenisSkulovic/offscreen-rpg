import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLogger } from '@offscreen/observability';
import '../dist/src/host/api-host.service.js';
import { ProcessEndClient } from '../dist/src/host/process-end.client.js';
import { startReleaseApi } from '../dist/src/start-release-api.js';

test('API-59 a failed startup logs one static record and exits nonzero', async (t) => {
  const written = { stdout: [], stderr: [] };
  for (const name of ['stdout', 'stderr']) {
    const stream = process[name];
    const write = stream.write.bind(stream);
    t.mock.method(stream, 'write', (chunk, ...rest) => {
      written[name].push(String(chunk));
      // Only stdout carries something else: the test runner's own report.
      const ours = name === 'stderr' || String(chunk).startsWith('{"level"');
      return ours || write(chunk, ...rest);
    });
  }
  try {
    await startReleaseApi({
      OTEL_SDK_DISABLED: 'true',
      API_PORT: 'SECRET-CANARY',
    });
    assert.equal(process.exitCode, 1);
  } finally {
    t.mock.restoreAll();
    process.exitCode = 0;
  }
  const output = [...written.stdout, ...written.stderr];
  assert.ok(!output.join('').includes('SECRET-CANARY'));
  assert.deepEqual(written.stderr, []);
  const records = written.stdout
    .filter((chunk) => chunk.startsWith('{"level"'))
    .map((line) => JSON.parse(line));
  assert.equal(records.length, 1);
  assert.equal(records[0].msg, 'api startup failed');
  assert.deepEqual(Object.keys(records[0]).sort(), [
    'level',
    'msg',
    'service',
    'time',
  ]);
});

test('API-60 an unhandled rejection writes one fixed record and exits nonzero', async (t) => {
  const lines = [];
  const handlers = {};
  t.mock.method(process, 'once', (event, handler) => {
    handlers[event] = handler;
    return process;
  });
  const exit = new Promise((resolve) =>
    t.mock.method(process, 'exit', resolve),
  );
  new ProcessEndClient().exitOnFatalError(
    createLogger(
      { serviceName: 'game-api' },
      { write: (line) => lines.push(JSON.parse(line)) },
    ),
  );
  t.mock.method(process.stdout, 'write', (_text, written) => written());
  try {
    handlers.unhandledRejection(new Error('SECRET-CANARY'));
    assert.equal(await exit, 1);
  } finally {
    t.mock.restoreAll();
    process.exitCode = 0;
  }
  assert.equal(handlers.uncaughtException, handlers.unhandledRejection);
  assert.deepEqual(
    lines.map((line) => line.msg),
    ['api fatal error'],
  );
  assert.ok(!JSON.stringify(lines).includes('SECRET-CANARY'));
});
