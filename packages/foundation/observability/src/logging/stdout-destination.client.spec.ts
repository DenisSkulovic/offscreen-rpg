import { expect, test } from 'vitest';

import { fakeStdout } from '../../test/fixtures/stdout.js';
import { StdoutDestination } from './stdout-destination.client.js';

/** A destination over a stream that keeps what is written to it. */
function setup(state: Parameters<typeof fakeStdout>[0] = {}) {
  const { stream, writes } = fakeStdout(state);
  return { destination: new StdoutDestination(stream), stream, writes };
}

function breakWrite(stream: NodeJS.WriteStream): void {
  Object.defineProperty(stream, 'write', {
    value: () => {
      throw new Error('boom');
    },
  });
}

test('OBS-2 a line is dropped while stdout waits to drain', () => {
  const { destination, writes } = setup({ writableNeedDrain: true });

  destination.write('line\n');

  expect(writes).toStrictEqual([]);
});

test.each([
  { unsent: 64 * 1024 - 2, written: ['x\n'] },
  { unsent: 64 * 1024 - 1, written: [] },
])(
  'OBS-2 OBS-32 with $unsent bytes unsent, a two-byte line is held to the 64 KiB bound',
  ({ unsent, written }) => {
    const { destination, writes } = setup({ writableLength: unsent });

    destination.write('x\n');

    expect(writes).toStrictEqual(written);
  },
);

test('OBS-32 the bound counts the bytes of a line, not its characters', () => {
  const { destination, writes } = setup({ writableLength: 64 * 1024 - 2 });

  // Two characters, three bytes.
  destination.write('é\n');

  expect(writes).toStrictEqual([]);
});

test('OBS-2 after a stdout error every later line is dropped', () => {
  const { destination, stream, writes } = setup();
  stream.emit('error', new Error('EPIPE'));

  destination.write('after-error\n');

  expect(writes).toStrictEqual([]);
});

test('OBS-2 OBS-41 a throwing write never throws into the caller and drops every later line', () => {
  const { destination, stream, writes } = setup();
  breakWrite(stream);
  destination.write('a\n');
  Object.defineProperty(stream, 'write', {
    value: (line: string) => writes.push(line),
  });

  destination.write('b\n');

  expect(writes).toStrictEqual([]);
});

test('OBS-41 repeated stdout errors with many loggers never throw, and one listener serves them all', () => {
  const { stream, writes } = setup();
  Array.from({ length: 19 }, () => new StdoutDestination(stream));
  stream.emit('error', new Error('EPIPE'));

  stream.emit('error', new Error('EPIPE'));
  new StdoutDestination(stream).write('late\n');

  expect(writes).toStrictEqual([]);
  expect(stream.listenerCount('error')).toBe(1);
});

test('OBS-2 the failure of one stream drops nothing written to another', () => {
  const failed = setup();
  failed.stream.emit('error', new Error('EPIPE'));
  const healthy = setup();

  healthy.destination.write('line\n');

  expect(healthy.writes).toStrictEqual(['line\n']);
});
