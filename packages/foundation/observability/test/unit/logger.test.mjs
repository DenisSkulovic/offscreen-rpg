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

test('logger writes one JSON line with service, level label and time', () => {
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

test('level filters lines below the configured level', () => {
  const { stream, writes } = fakeStdout();
  createLogger(
    { serviceName: 's', level: 'warn' },
    createStdoutDestination(stream),
  ).info('hidden');
  assert.equal(writes.length, 0);
});

test('destination drops lines while stdout needs drain', () => {
  const { stream, writes } = fakeStdout({ writableNeedDrain: true });
  createStdoutDestination(stream).write('line\n');
  assert.equal(writes.length, 0);
});

test('destination drops a line that would exceed the pending byte bound', () => {
  const { stream, writes } = fakeStdout({ writableLength: 64 * 1024 });
  createStdoutDestination(stream).write('x\n');
  assert.equal(writes.length, 0);
});

test('destination stays failed after a stdout error and after a synchronous throw', () => {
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

test('many loggers share one error listener and a second error does not throw', () => {
  const { stream, writes } = fakeStdout();
  for (let i = 0; i < 20; i++) createStdoutDestination(stream);
  assert.equal(stream.listenerCount('error'), 1);
  stream.emit('error', new Error('EPIPE'));
  assert.doesNotThrow(() => stream.emit('error', new Error('EPIPE')));
  createStdoutDestination(stream).write('late\n');
  assert.equal(writes.length, 0);
});
