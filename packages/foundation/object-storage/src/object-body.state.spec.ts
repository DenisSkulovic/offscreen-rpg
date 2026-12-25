import { getEventListeners } from 'node:events';
import { Readable } from 'node:stream';
import { setImmediate as turn } from 'node:timers/promises';

import { expect, test } from 'vitest';

import { body, sample } from '../test/fixtures/body.js';
import type { BodyLog } from '../test/fixtures/body.js';
import { thrownBy } from '../test/fixtures/failure.js';
import { storageError } from '../test/fixtures/storage-error.js';
import { ObjectBody } from './object-body.state.js';

interface Response {
  readonly Body?: unknown;
  readonly ContentLength?: unknown;
}

async function read(
  response: Response,
  maxBytes: number,
  signal: AbortSignal = new AbortController().signal,
): Promise<Uint8Array> {
  return await ObjectBody.read(response, maxBytes, signal);
}

/** A body that never pushes: it stalls until it is destroyed. */
function makeStalledBody(): Readable {
  return new Readable({
    read() {
      // Nothing arrives.
    },
  });
}

test.each(
  [0, 1, 2, 3, 10, 257].flatMap((length) => [
    { length, declared: length },
    { length, declared: undefined },
  ]),
)(
  'OBJ-16 a read of $length bytes with the declared length $declared returns exactly the stored bytes',
  async ({ length, declared }) => {
    const response = { Body: body(sample(length)), ContentLength: declared };

    const bytes = await read(response, 4096);

    expect(bytes).toStrictEqual(sample(length));
  },
);

test.each([{ declared: 8 }, { declared: undefined }])(
  'OBJ-16 OBJ-31 an object at the limit with the declared length $declared is returned',
  async ({ declared }) => {
    const response = { Body: body(sample(8)), ContentLength: declared };

    const bytes = await read(response, 8);

    expect(bytes).toStrictEqual(sample(8));
  },
);

test('OBJ-17 a declared length over the limit is too-large and the body is destroyed unread', async () => {
  const log: BodyLog = {};

  const call = read({ Body: body(sample(8), log), ContentLength: 8 }, 7);

  await expect(call).rejects.toMatchObject(storageError('too-large'));
  expect(log).toStrictEqual({ destroyed: true });
});

test('OBJ-17 OBJ-31 a longer body of undeclared length is too-large and read no further', async () => {
  const log: BodyLog = {};

  const call = read({ Body: body(sample(100), log) }, 7);

  await expect(call).rejects.toMatchObject(storageError('too-large'));
  expect(log.destroyed).toBe(true);
  expect(log.offset).toBeLessThan(100);
});

test.each([
  { declared: -1, code: 'unavailable' },
  { declared: 1.5, code: 'unavailable' },
  { declared: Number.NaN, code: 'unavailable' },
  { declared: '4', code: 'unavailable' },
  { declared: null, code: 'unavailable' },
  { declared: Number.MAX_SAFE_INTEGER + 2, code: 'unavailable' },
  { declared: 4096, code: 'too-large' },
])(
  'OBJ-17 OBJ-19 a declared length of $declared is $code and the body is destroyed',
  async ({ declared, code }) => {
    const log: BodyLog = {};

    const call = read(
      { Body: body(sample(4), log), ContentLength: declared },
      1024,
    );

    await expect(call).rejects.toMatchObject(storageError(code));
    expect(log.destroyed).toBe(true);
  },
);

test.each([
  { fault: 'shorter', length: 3, declared: 5 },
  { fault: 'longer', length: 6, declared: 4 },
])(
  'OBJ-19 a body $fault than its declared length is unavailable',
  async ({ length, declared }) => {
    const response = { Body: body(sample(length)), ContentLength: declared };

    const call = read(response, 64);

    await expect(call).rejects.toMatchObject(storageError('unavailable'));
  },
);

test.each([
  { kind: 'absent', Body: undefined },
  { kind: 'null', Body: null },
  { kind: 'a string', Body: 'text' },
  { kind: 'bytes and no stream', Body: new Uint8Array(2) },
  {
    kind: 'an async iterable and no Node stream',
    Body: {
      [Symbol.asyncIterator]() {
        // Refused before iteration.
      },
    },
  },
  { kind: 'a web stream', Body: new ReadableStream() },
])('OBJ-19 a body that is $kind is unavailable', async ({ Body }) => {
  const call = read({ Body }, 8);

  await expect(call).rejects.toMatchObject(storageError('unavailable'));
});

test('OBJ-19 a stream of chunks that are not bytes is unavailable and closed', async () => {
  const strings = Readable.from(['ab'], { objectMode: true });
  let closed = false;
  strings.on('close', () => {
    closed = true;
  });

  const call = read({ Body: strings }, 8);

  await expect(call).rejects.toMatchObject(storageError('unavailable'));
  expect(closed).toBe(true);
});

test('OBJ-18 OBJ-39 a failure while reading the body is unavailable, never missing', async () => {
  const failing = new Readable({
    read() {
      this.destroy(
        Object.assign(new Error('late'), {
          name: 'NoSuchKey',
          $metadata: { httpStatusCode: 404 },
        }),
      );
    },
  });

  const call = read({ Body: failing }, 8);

  await expect(call).rejects.toMatchObject(storageError('unavailable'));
});

test('OBJ-22 OBJ-24 an abort while the body is stalled abandons it and rejects after it settles', async () => {
  const stalled = makeStalledBody();
  let closed = false;
  stalled.on('close', () => {
    closed = true;
  });
  const controller = new AbortController();
  const pending = thrownBy(read({ Body: stalled }, 8, controller.signal));
  await turn();

  controller.abort();

  await expect(pending).resolves.toMatchObject(storageError('unavailable'));
  expect(stalled.destroyed).toBe(true);
  expect(closed).toBe(true);
});

test('OBJ-22 a signal already aborted when the read starts destroys the body unread', async () => {
  const log: BodyLog = {};

  const call = read(
    { Body: body(sample(4), log), ContentLength: 4 },
    8,
    AbortSignal.abort(),
  );

  await expect(call).rejects.toMatchObject(storageError('unavailable'));
  expect(log).toStrictEqual({ destroyed: true });
});

test('OBJ-24 a refused body has finished its teardown when the call rejects', async () => {
  let torn = false;
  const slow = new Readable({
    read() {
      this.push(new Uint8Array(9));
    },
    destroy(error, callback) {
      setImmediate(() => {
        torn = true;
        callback(error);
      });
    },
  });

  const call = read({ Body: slow }, 8);

  await expect(call).rejects.toMatchObject(storageError('too-large'));
  expect(torn).toBe(true);
});

test('OBJ-24 nothing stays registered on the signal after a read that returns or one that is refused', async () => {
  const { signal } = new AbortController();
  await read({ Body: body(sample(2)) }, 8, signal);

  const refused = read({ Body: body(sample(9)) }, 8, signal);

  await expect(refused).rejects.toMatchObject(storageError('too-large'));
  expect(getEventListeners(signal, 'abort')).toStrictEqual([]);
});
