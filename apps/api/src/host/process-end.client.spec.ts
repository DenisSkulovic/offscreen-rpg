// The process's signals, fatal errors and exit, each stood in: nothing ends the test process.
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { test, type TestContext } from 'node:test';
import { createLogger } from '@offscreen/observability';
import { ProcessEndClient } from './process-end.client.js';

/** Takes the handlers the client registers and the code it would exit with. */
function processStandIn(t: TestContext) {
  const handlers: Record<string, (reason?: unknown) => void> = {};
  t.mock.method(
    process,
    'once',
    (event: string, handler: (reason?: unknown) => void) => {
      handlers[event] = handler;
      return process;
    },
  );
  const exited = new EventEmitter();
  const codes: unknown[] = [];
  t.mock.method(process, 'exit', (code: unknown) => {
    codes.push(code);
    exited.emit('exit', code);
  });
  const restore = () => {
    t.mock.restoreAll();
    process.exitCode = 0;
  };
  return { handlers, exited, codes, restore };
}

/**
 * The client's empty write is answered by `flush`; the test runner's own report, which also
 * goes to stdout, is written as always.
 */
function onEmptyWrite(t: TestContext, flush: (done: () => void) => void) {
  const write = process.stdout.write.bind(process.stdout);
  t.mock.method(
    process.stdout,
    'write',
    (chunk: string | Uint8Array, done?: () => void) => {
      if (chunk !== '' || !done) {
        return write(chunk, done);
      }
      flush(done);
      return true;
    },
  );
}

/** Output counts as written at once. */
const flushed = (t: TestContext) => {
  onEmptyWrite(t, (done) => {
    done();
  });
};

const isLogRecord = (value: unknown): value is { msg: string } =>
  typeof value === 'object' && value !== null && 'msg' in value;

/** One line of the process log. */
function logRecord(line: string) {
  const record: unknown = JSON.parse(line);
  assert.ok(isLogRecord(record));
  return record;
}

test('API-60 either stop signal is taken once, and a stop that rejects exits nonzero', async (t) => {
  const { handlers, exited, restore } = processStandIn(t);
  flushed(t);
  try {
    new ProcessEndClient().onStopSignal(() =>
      Promise.reject(new Error('not stopped')),
    );
    const exit = once(exited, 'exit');
    handlers.SIGTERM?.();
    assert.deepEqual(await exit, [1]);
  } finally {
    restore();
  }
  assert.deepEqual(Object.keys(handlers), ['SIGTERM', 'SIGINT']);
});

test('API-60 a stop that succeeds leaves the exit to the stop itself', async (t) => {
  const { handlers, codes, restore } = processStandIn(t);
  flushed(t);
  let stops = 0;
  try {
    new ProcessEndClient().onStopSignal(() => {
      stops += 1;
      return Promise.resolve();
    });
    handlers.SIGINT?.();
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    restore();
  }
  assert.equal(stops, 1);
  assert.deepEqual(codes, []);
});

test('API-60 an unhandled rejection writes one fixed record and exits nonzero', async (t) => {
  const lines: { msg: string }[] = [];
  const { handlers, exited, restore } = processStandIn(t);
  const exit = once(exited, 'exit');
  new ProcessEndClient().exitOnFatalError(
    createLogger(
      { serviceName: 'game-api' },
      {
        write: (line: string) => lines.push(logRecord(line)),
      },
    ),
  );
  flushed(t);
  try {
    handlers.unhandledRejection?.(new Error('SECRET-CANARY'));
    assert.deepEqual(await exit, [1]);
  } finally {
    restore();
  }
  assert.equal(handlers.uncaughtException, handlers.unhandledRejection);
  assert.deepEqual(
    lines.map((line) => line.msg),
    ['api fatal error'],
  );
  assert.ok(!JSON.stringify(lines).includes('SECRET-CANARY'));
});

test('API-60 the process ends only once what was written has been handed to the system', (t) => {
  const { codes, restore } = processStandIn(t);
  let written: (() => void) | undefined;
  onEmptyWrite(t, (done) => {
    written = done;
  });
  try {
    new ProcessEndClient().exitAfterOutput(1);
    const before = [...codes];
    const status = process.exitCode;
    written?.();
    const after = [...codes];
    t.mock.restoreAll();
    assert.deepEqual([before, status, after], [[], 1, [1]]);
  } finally {
    restore();
  }
});
