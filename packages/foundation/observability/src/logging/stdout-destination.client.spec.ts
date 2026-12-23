import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Writable } from 'node:stream';
import { z } from 'zod';
import { StdoutDestination } from './stdout-destination.client.js';

// A stdout stream that keeps what is written to it instead of writing.

function fakeStdout({ writableNeedDrain = false, writableLength = 0 } = {}) {
  const writes: string[] = [];
  // The destination reads only what is defined on the stream here.
  const stream = z
    .custom<NodeJS.WriteStream>((value) => value instanceof Writable)
    .parse(
      new Writable({
        write: (_chunk, _encoding, done) => {
          done();
        },
      }),
    );
  Object.defineProperty(stream, 'write', {
    writable: true,
    value: (line: string) => {
      writes.push(line);
      return true;
    },
  });
  Object.defineProperty(stream, 'writableNeedDrain', {
    value: writableNeedDrain,
  });
  Object.defineProperty(stream, 'writableLength', { value: writableLength });
  return { stream, writes };
}

test('OBS-2 a line is dropped while stdout waits to drain', () => {
  const { stream, writes } = fakeStdout({ writableNeedDrain: true });
  new StdoutDestination(stream).write('line\n');
  assert.equal(writes.length, 0);
});

test('OBS-2 OBS-32 a line that would take unsent stdout data past 64 KiB is dropped', () => {
  const under = fakeStdout({ writableLength: 64 * 1024 - 2 });
  new StdoutDestination(under.stream).write('x\n');
  assert.equal(under.writes.length, 1);
  const over = fakeStdout({ writableLength: 64 * 1024 - 1 });
  new StdoutDestination(over.stream).write('x\n');
  assert.equal(over.writes.length, 0);
});

test('OBS-32 the bound counts the bytes of a line, not its characters', () => {
  const { stream, writes } = fakeStdout({ writableLength: 64 * 1024 - 2 });
  // Two characters, three bytes.
  new StdoutDestination(stream).write('é\n');
  assert.equal(writes.length, 0);
});

test('OBS-2 after a stdout error or a throwing write, logging never throws and drops every later line', () => {
  const failing = fakeStdout();
  const destination = new StdoutDestination(failing.stream);
  failing.stream.emit('error', new Error('EPIPE'));
  destination.write('after-error\n');
  assert.equal(failing.writes.length, 0);

  const throwing = fakeStdout();
  Object.defineProperty(throwing.stream, 'write', {
    value: () => {
      throw new Error('boom');
    },
  });
  const second = new StdoutDestination(throwing.stream);
  assert.doesNotThrow(() => {
    second.write('a\n');
  });
  Object.defineProperty(throwing.stream, 'write', {
    value: (line: string) => throwing.writes.push(line),
  });
  second.write('b\n');
  assert.equal(throwing.writes.length, 0);
});

test('OBS-2 repeated stdout errors with many loggers never throw', () => {
  const { stream, writes } = fakeStdout();
  for (let i = 0; i < 20; i++) {
    new StdoutDestination(stream);
  }
  stream.emit('error', new Error('EPIPE'));
  assert.doesNotThrow(() => stream.emit('error', new Error('EPIPE')));
  new StdoutDestination(stream).write('late\n');
  assert.equal(writes.length, 0);
  assert.equal(stream.listenerCount('error'), 1);
});

test('OBS-2 the failure of one stream drops nothing written to another', () => {
  const failed = fakeStdout();
  new StdoutDestination(failed.stream);
  failed.stream.emit('error', new Error('EPIPE'));
  const healthy = fakeStdout();
  new StdoutDestination(healthy.stream).write('line\n');
  assert.deepEqual(healthy.writes, ['line\n']);
});
