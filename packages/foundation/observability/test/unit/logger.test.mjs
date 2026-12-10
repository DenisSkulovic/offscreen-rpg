import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import { createLogger, createStdoutDestination } from '../../dist/index.js';

function fakeStdout({ writableNeedDrain = false, writableLength = 0 } = {}) {
  const writes = [];
  const stream = new Writable({ write: (_c, _e, cb) => cb() });
  stream.write = (line) => {
    writes.push(line);
    return true;
  };
  Object.defineProperty(stream, 'writableNeedDrain', {
    value: writableNeedDrain,
  });
  Object.defineProperty(stream, 'writableLength', { value: writableLength });
  return { stream, writes };
}

test('OBS-1 the logger writes one JSON line with service, level name, time and message', () => {
  const { stream, writes } = fakeStdout();
  createLogger(
    { serviceName: 'game-api', level: 'info' },
    createStdoutDestination(stream),
  ).info({ outcome: 'ok' }, 'request completed');
  const record = JSON.parse(writes[0]);
  assert.equal(record.service, 'game-api');
  assert.equal(record.level, 'info');
  assert.equal(record.outcome, 'ok');
  assert.equal(record.msg, 'request completed');
  assert.match(record.time, /^\d{4}-\d\d-\d\dT/);
});

test('OBS-1 records below the configured level are not written', () => {
  const { stream, writes } = fakeStdout();
  createLogger(
    { serviceName: 's', level: 'warn' },
    createStdoutDestination(stream),
  ).info('hidden');
  assert.equal(writes.length, 0);
});

test('OBS-2 a line is dropped while stdout waits to drain', () => {
  const { stream, writes } = fakeStdout({ writableNeedDrain: true });
  createStdoutDestination(stream).write('line\n');
  assert.equal(writes.length, 0);
});

test('OBS-2 OBS-32 a line that would take unsent stdout data past 64 KiB is dropped', () => {
  const under = fakeStdout({ writableLength: 64 * 1024 - 2 });
  createStdoutDestination(under.stream).write('x\n');
  assert.equal(under.writes.length, 1);
  const over = fakeStdout({ writableLength: 64 * 1024 - 1 });
  createStdoutDestination(over.stream).write('x\n');
  assert.equal(over.writes.length, 0);
});

test('OBS-2 after a stdout error or a throwing write, logging never throws and drops every later line', () => {
  const failing = fakeStdout();
  const destination = createStdoutDestination(failing.stream);
  failing.stream.emit('error', new Error('EPIPE'));
  destination.write('after-error\n');
  assert.equal(failing.writes.length, 0);

  const throwing = fakeStdout();
  throwing.stream.write = () => {
    throw new Error('boom');
  };
  const second = createStdoutDestination(throwing.stream);
  assert.doesNotThrow(() => second.write('a\n'));
  throwing.stream.write = (line) => throwing.writes.push(line);
  second.write('b\n');
  assert.equal(throwing.writes.length, 0);
});

test('OBS-2 repeated stdout errors with many loggers never throw', () => {
  const { stream, writes } = fakeStdout();
  for (let i = 0; i < 20; i++) createStdoutDestination(stream);
  stream.emit('error', new Error('EPIPE'));
  assert.doesNotThrow(() => stream.emit('error', new Error('EPIPE')));
  createStdoutDestination(stream).write('late\n');
  assert.equal(writes.length, 0);
});
