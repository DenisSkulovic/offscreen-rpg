import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { createLogger, createStdoutDestination } from '../../src/index.js';
import { z } from 'zod';
import { fakeStdout } from '../fixtures/stdout.js';

// The factories are wiring, so they have no spec beside them: they are proven here.

/** What the logger wrote, as the parsed JSON lines. */
function lines(writes: readonly string[]) {
  return writes.map((line) => {
    assert.ok(line.endsWith('\n') && line.indexOf('\n') === line.length - 1);
    return z.record(z.string(), z.unknown()).parse(JSON.parse(line));
  });
}
function capture() {
  const writes: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((line) => {
    writes.push(String(line));
    return true;
  });
  return writes;
}
test('OBS-1 the logger writes one JSON line with service, level name, time and message', () => {
  const { stream, writes } = fakeStdout();
  createLogger(
    {
      serviceName: 'game-api',
      level: 'info',
    },
    createStdoutDestination(stream),
  ).info(
    {
      outcome: 'ok',
    },
    'request completed',
  );
  const [record] = lines(writes);
  assert.ok(record);
  assert.deepEqual(Object.keys(record).sort(), [
    'level',
    'msg',
    'outcome',
    'service',
    'time',
  ]);
  assert.equal(record.service, 'game-api');
  assert.equal(record.level, 'info');
  assert.equal(record.outcome, 'ok');
  assert.equal(record.msg, 'request completed');
  assert.match(String(record.time), /^\d{4}-\d\d-\d\dT/);
});
test('OBS-1 records below the configured level are not written', () => {
  const { stream, writes } = fakeStdout();
  createLogger(
    {
      serviceName: 's',
      level: 'warn',
    },
    createStdoutDestination(stream),
  ).info('hidden');
  assert.equal(writes.length, 0);
});
test('OBS-1 a record at the configured level is written, and without a level the threshold is info', () => {
  const { stream, writes } = fakeStdout();
  const destination = createStdoutDestination(stream);
  createLogger(
    {
      serviceName: 's',
      level: 'warn',
    },
    destination,
  ).warn('at');
  const byDefault = createLogger(
    {
      serviceName: 's',
    },
    destination,
  );
  byDefault.debug('below');
  byDefault.info('at default');
  assert.deepEqual(
    lines(writes).map((record) => record.msg),
    ['at', 'at default'],
  );
});
test('OBS-1 without a destination the lines go to stdout', () => {
  const writes = capture();
  createLogger({
    serviceName: 's',
  }).info('to stdout');
  vi.restoreAllMocks();
  assert.deepEqual(
    lines(writes).map((record) => record.msg),
    ['to stdout'],
  );
});
test('OBS-1 a destination made without a stream writes to stdout', () => {
  const writes = capture();
  createStdoutDestination().write('line\n');
  vi.restoreAllMocks();
  assert.deepEqual(writes, ['line\n']);
});
