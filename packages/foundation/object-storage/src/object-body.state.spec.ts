import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { body, sample, type BodyLog } from '../test/fixtures/body.js';
import { code } from '../test/fixtures/code.js';
import { ObjectBody } from './object-body.state.js';

const read = (
  response: { Body?: unknown; ContentLength?: unknown },
  maxBytes: number,
  signal: AbortSignal = new AbortController().signal,
) => ObjectBody.read(response, maxBytes, signal);

test('OBJ-16 reads of known and unknown length return exactly the stored bytes', async () => {
  for (const n of [0, 1, 2, 3, 10, 257]) {
    const bytes = sample(n);
    for (const declared of [n, undefined]) {
      const out = await read(
        { Body: body(bytes), ContentLength: declared },
        4096,
      );
      assert.deepEqual(out, bytes, `n=${String(n)} ${String(declared)}`);
    }
  }
});

test('OBJ-16 OBJ-17 OBJ-31 an object at the limit is returned; a longer one is too-large and read no further', async () => {
  const bytes = sample(8);
  assert.deepEqual(
    await read({ Body: body(bytes), ContentLength: 8 }, 8),
    bytes,
  );
  assert.deepEqual(await read({ Body: body(bytes) }, 8), bytes);
  const log: BodyLog = {};
  await assert.rejects(
    read({ Body: body(bytes, log), ContentLength: 8 }, 7),
    code('too-large'),
  );
  assert.equal(log.pulls, undefined, 'declared oversize never reads the body');
  assert.equal(log.destroyed, true, 'declared oversize destroys the body');
  const unknown: BodyLog = {};
  const long = sample(100);
  await assert.rejects(
    read({ Body: body(long, unknown) }, 7),
    code('too-large'),
  );
  assert.equal(unknown.destroyed, true);
  assert.ok(
    (unknown.offset ?? long.length) < long.length,
    'oversize stops consumption early',
  );
});

test('OBJ-19 an invalid declared length, a short body and an overrun are unavailable', async () => {
  for (const [ContentLength, expected] of [
    [-1, 'unavailable'],
    [1.5, 'unavailable'],
    [Number.NaN, 'unavailable'],
    ['4', 'unavailable'],
    [null, 'unavailable'],
    [Number.MAX_SAFE_INTEGER + 2, 'unavailable'],
    [4096, 'too-large'],
  ] as const) {
    const log: BodyLog = {};
    await assert.rejects(
      read({ Body: body(sample(4), log), ContentLength }, 1024),
      code(expected),
      String(ContentLength),
    );
    assert.equal(log.destroyed, true);
  }
  await assert.rejects(
    read({ Body: body(sample(3)), ContentLength: 5 }, 64),
    code('unavailable'),
  );
  await assert.rejects(
    read({ Body: body(sample(6)), ContentLength: 4 }, 64),
    code('unavailable'),
  );
});

test('OBJ-19 an absent, unsupported or non-byte body is unavailable', async () => {
  for (const Body of [
    undefined,
    null,
    'text',
    new Uint8Array(2),
    {
      [Symbol.asyncIterator]() {
        // Not a Node Readable: refused before iteration.
      },
    },
    new ReadableStream(),
  ]) {
    await assert.rejects(read({ Body }, 8), code('unavailable'));
  }
  let closed = false;
  const strings = Readable.from(['ab'], { objectMode: true });
  strings.on('close', () => (closed = true));
  await assert.rejects(read({ Body: strings }, 8), code('unavailable'));
  assert.equal(closed, true);
});

test('OBJ-18 a failure while reading the body is unavailable, never missing', async () => {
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
  await assert.rejects(read({ Body: failing }, 8), code('unavailable'));
});

test('OBJ-22 OBJ-24 an abort while the body is stalled abandons it and rejects after it settles', async () => {
  const stalled = new Readable({
    read() {
      // Never pushes: the body stalls until it is destroyed.
    },
  });
  let closed = false;
  stalled.on('close', () => (closed = true));
  const controller = new AbortController();
  const pending = read({ Body: stalled }, 8, controller.signal);
  setImmediate(() => {
    controller.abort();
  });
  await assert.rejects(pending, code('unavailable'));
  assert.equal(stalled.destroyed, true);
  assert.equal(closed, true);
});

test('OBJ-22 a signal already aborted when the read starts destroys the body', async () => {
  const log: BodyLog = {};
  await assert.rejects(
    read(
      { Body: body(sample(4), log), ContentLength: 4 },
      8,
      AbortSignal.abort(),
    ),
    code('unavailable'),
  );
  assert.equal(log.destroyed, true);
  assert.equal(log.pulls, undefined, 'the body is never read');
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
  await assert.rejects(read({ Body: slow }, 8), code('too-large'));
  assert.equal(torn, true);
});

test('OBJ-24 nothing stays registered on the signal after a read', async () => {
  const { signal } = new AbortController();
  await read({ Body: body(sample(2)) }, 8, signal);
  await assert.rejects(read({ Body: body(sample(9)) }, 8, signal));
  assert.equal(getEventListeners(signal, 'abort').length, 0);
});
