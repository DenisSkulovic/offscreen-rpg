// The process's signals, fatal errors and exit, each stood in: nothing ends the test process.
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { test, vi } from 'vitest';
import { createLogger } from '@offscreen/observability';
import { ProcessEndClient } from './process-end.client.js';

/** Takes the handlers the client registers and the code it would exit with. */
function processStandIn() {
  const handlers: Record<string, (reason?: unknown) => void> = {};
  const take = (
    event: string | symbol,
    handler: (reason?: unknown) => void,
  ) => {
    handlers[String(event)] = handler;
    return process;
  };
  vi.spyOn(process, 'on').mockImplementation(take);
  vi.spyOn(process, 'once').mockImplementation(take);
  const exited = new EventEmitter();
  const codes: unknown[] = [];
  // Typed as answering: Node declares that it never does.
  const ending: { exit(code?: unknown): void } = process;
  vi.spyOn(ending, 'exit').mockImplementation((code) => {
    codes.push(code);
    exited.emit('exit', code);
  });
  const restore = () => {
    vi.restoreAllMocks();
    process.exitCode = 0;
  };
  return { handlers, exited, codes, restore };
}

/** The client's empty write is answered by `flush`; any other goes out as always. */
function onEmptyWrite(flush: (done: () => void) => void) {
  const write = process.stdout.write.bind(process.stdout);
  const output: {
    write(chunk: string | Uint8Array, done?: () => void): boolean;
  } = process.stdout;
  vi.spyOn(output, 'write').mockImplementation((chunk, done) => {
    if (chunk !== '' || !done) {
      return write(chunk, done);
    }
    flush(done);
    return true;
  });
}

/** Output counts as written at once. */
const flushed = () => {
  onEmptyWrite((done) => {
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

test('API-57 a signal that follows, of either kind, neither ends the process nor stops it again', async () => {
  const signals = ['SIGTERM', 'SIGINT'] as const;
  const before = signals.map((signal) => process.listeners(signal));
  const stop = vi.fn(() => Promise.resolve());
  try {
    new ProcessEndClient().onStopSignal(stop);
    for (const signal of [...signals, ...signals]) {
      // Without a listener the signal would end the process.
      assert.ok(process.emit(signal, signal), signal);
    }
    await Promise.resolve();
    assert.equal(stop.mock.calls.length, 1);
  } finally {
    signals.forEach((signal, at) => {
      for (const listener of process.listeners(signal)) {
        if (!before[at]?.includes(listener)) {
          process.removeListener(signal, listener);
        }
      }
    });
  }
});

test('API-60 either stop signal is listened for, and a stop that rejects exits nonzero', async () => {
  const { handlers, exited, restore } = processStandIn();
  flushed();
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

test('API-60 a stop that succeeds leaves the exit to the stop itself', async () => {
  const { handlers, codes, restore } = processStandIn();
  flushed();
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

test('API-60 an unhandled rejection writes one fixed record and exits nonzero', async () => {
  const lines: { msg: string }[] = [];
  const { handlers, exited, restore } = processStandIn();
  const exit = once(exited, 'exit');
  new ProcessEndClient().exitOnFatalError(
    createLogger(
      { serviceName: 'game-api' },
      {
        write: (line: string) => lines.push(logRecord(line)),
      },
    ),
  );
  flushed();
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

test('API-60 the process ends only once what was written has been handed to the system', () => {
  const { codes, restore } = processStandIn();
  let written: (() => void) | undefined;
  onEmptyWrite((done) => {
    written = done;
  });
  try {
    new ProcessEndClient().exitAfterOutput(1);
    const before = [...codes];
    const status = process.exitCode;
    written?.();
    const after = [...codes];
    vi.restoreAllMocks();
    assert.deepEqual([before, status, after], [[], 1, [1]]);
  } finally {
    restore();
  }
});
