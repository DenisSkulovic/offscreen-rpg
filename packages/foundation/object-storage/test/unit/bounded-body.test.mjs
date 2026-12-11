import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { maximumObjectBytes, ObjectStorageError } from '../../dist/index.js';
import { S3ObjectStorage } from '../../dist/s3-object-storage.js';

// Specification tests of bounded reads, cancellation and the call deadline of the storage that
// createObjectStorage builds, through its internal adapter: real SDK command objects, an injected
// `send` and lazy Node Readable bodies.

const code = (c) => (e) => e instanceof ObjectStorageError && e.code === c;

/** Lazy source of small views over larger distinct backing arrays; `log` records pulls and teardown. */
function body(bytes, log = {}, step = 3) {
  return new Readable({
    objectMode: true,
    highWaterMark: 1,
    read() {
      log.pulls = (log.pulls ?? 0) + 1;
      if (log.offset === undefined) log.offset = 0;
      if (log.offset >= bytes.length) return this.push(null);
      const backing = new Uint8Array(bytes.length + 64).fill(0xee);
      backing.set(bytes, 32);
      const end = Math.min(log.offset + step, bytes.length);
      this.push(backing.subarray(32 + log.offset, 32 + end));
      log.offset = end;
    },
    destroy(error, callback) {
      log.destroyed = true;
      callback(error);
    },
  });
}

function storage(respond) {
  return new S3ObjectStorage({
    bucket: 'lab',
    client: {
      async send(command, options) {
        assert.ok(command instanceof GetObjectCommand);
        return respond(command, options);
      },
    },
  });
}

const sample = (n) =>
  Uint8Array.from({ length: n }, (_, i) => (i * 7 + 1) & 0xff);

test('OBJ-16 reads of known and unknown length return exactly the stored bytes', async () => {
  for (const n of [0, 1, 2, 3, 10, 257]) {
    const bytes = sample(n);
    for (const declared of [n, undefined]) {
      const out = await storage(() => ({
        Body: body(bytes),
        ContentLength: declared,
      })).get('a.bin', 4096);
      assert.deepEqual(out, bytes, `n=${n} declared=${declared}`);
    }
  }
});

test('OBJ-16 OBJ-17 OBJ-31 an object at the limit is returned; a longer one is too-large and read no further', async () => {
  const bytes = sample(8);
  assert.deepEqual(
    await storage(() => ({ Body: body(bytes), ContentLength: 8 })).get(
      'a.bin',
      8,
    ),
    bytes,
  );
  assert.deepEqual(
    await storage(() => ({ Body: body(bytes) })).get('a.bin', 8),
    bytes,
  );
  const log = {};
  await assert.rejects(
    () =>
      storage(() => ({ Body: body(bytes, log), ContentLength: 8 })).get(
        'a.bin',
        7,
      ),
    code('too-large'),
  );
  assert.equal(log.pulls, undefined, 'declared oversize never reads the body');
  assert.equal(log.destroyed, true, 'declared oversize destroys the body');
  const unknown = {};
  const long = sample(100);
  await assert.rejects(
    () => storage(() => ({ Body: body(long, unknown) })).get('a.bin', 7),
    code('too-large'),
  );
  assert.equal(unknown.destroyed, true);
  assert.ok(unknown.offset < long.length, 'oversize stops consumption early');
});

test('OBJ-20 a read limit that is not an integer from 1 to the ceiling is a RangeError and sends nothing', async () => {
  let sent = 0;
  const s = new S3ObjectStorage({
    bucket: 'lab',
    client: { send: async () => void (sent += 1) },
  });
  for (const bad of [0, -1, 1.5, Number.NaN, '8', maximumObjectBytes + 1]) {
    await assert.rejects(() => s.get('a.bin', bad), RangeError, String(bad));
  }
  assert.equal(sent, 0);
});

test('OBJ-19 an invalid declared length, a short body and an overrun are unavailable', async () => {
  for (const ContentLength of [
    -1,
    1.5,
    Number.NaN,
    '4',
    null,
    Number.MAX_SAFE_INTEGER + 2,
    4096,
  ]) {
    const log = {};
    await assert.rejects(
      () =>
        storage(() => ({ Body: body(sample(4), log), ContentLength })).get(
          'a.bin',
          1024,
        ),
      Number.isSafeInteger(ContentLength) && ContentLength > 1024
        ? code('too-large')
        : code('unavailable'),
      String(ContentLength),
    );
    assert.equal(log.destroyed, true);
  }
  await assert.rejects(
    () =>
      storage(() => ({ Body: body(sample(3)), ContentLength: 5 })).get(
        'a.bin',
        64,
      ),
    code('unavailable'),
  );
  await assert.rejects(
    () =>
      storage(() => ({ Body: body(sample(6)), ContentLength: 4 })).get(
        'a.bin',
        64,
      ),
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
    await assert.rejects(
      () => storage(() => ({ Body })).get('a.bin', 8),
      code('unavailable'),
    );
  }
  const log = {};
  const strings = Readable.from(['ab'], { objectMode: true });
  strings.on('close', () => (log.closed = true));
  await assert.rejects(
    () => storage(() => ({ Body: strings })).get('a.bin', 8),
    code('unavailable'),
  );
  assert.equal(log.closed, true);
});

test('OBJ-18 a failure while reading the body is unavailable, never missing', async () => {
  const failing = new Readable({
    read() {
      const error = new Error('late');
      error.name = 'NoSuchKey';
      error.$metadata = { httpStatusCode: 404 };
      this.destroy(error);
    },
  });
  await assert.rejects(
    () => storage(() => ({ Body: failing })).get('a.bin', 8),
    code('unavailable'),
  );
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
  const pending = storage(() => ({ Body: stalled })).get(
    'a.bin',
    8,
    controller.signal,
  );
  setImmediate(() => controller.abort());
  await assert.rejects(() => pending, code('unavailable'));
  assert.equal(stalled.destroyed, true);
  assert.equal(closed, true);
});

test('OBJ-22 an abort between the answer and the body read is honoured', async () => {
  const controller = new AbortController();
  const log = {};
  const s = storage(() => {
    controller.abort();
    return { Body: body(sample(4), log), ContentLength: 4 };
  });
  await assert.rejects(
    () => s.get('a.bin', 8, controller.signal),
    code('unavailable'),
  );
  assert.equal(log.destroyed, true);
});

test('OBJ-21 an already aborted call sends nothing', async () => {
  let sent = 0;
  const s = new S3ObjectStorage({
    bucket: 'lab',
    client: { send: async () => void (sent += 1) },
  });
  const aborted = AbortSignal.abort();
  await assert.rejects(() => s.get('a.bin', 8, aborted), code('unavailable'));
  await assert.rejects(
    () => s.putIfAbsent('a.bin', new Uint8Array(1), 'text/plain', aborted),
    code('unavailable'),
  );
  assert.equal(sent, 0);
});

test('OBJ-22 OBJ-24 an abort while the request is pending rejects only after the request settles', async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  let seen;
  const s = storage(async (_command, options) => {
    seen = options.abortSignal;
    await gate;
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  });
  const controller = new AbortController();
  let settled = false;
  const pending = s.get('a.bin', 8, controller.signal).then(
    () => (settled = true),
    () => (settled = true),
  );
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(seen.aborted, true, 'handler receives the combined signal');
  assert.equal(
    settled,
    false,
    'wrapper does not complete before the handler settles',
  );
  release();
  await pending;
  assert.equal(settled, true);
});

test('OBJ-23 the call deadline aborts a call in progress and never a finished one', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let seen;
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const s = storage(async (_command, options) => {
    seen = options.abortSignal;
    await gate;
    throw new Error('deadline');
  });
  const pending = s.get('a.bin', 8).catch((e) => e);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(seen.aborted, false);
  t.mock.timers.tick(29_999);
  assert.equal(seen.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(seen.aborted, true);
  release();
  assert.ok(code('unavailable')(await pending));

  let signal;
  const ok = storage((_command, options) => {
    signal = options.abortSignal;
    return { Body: body(sample(2)), ContentLength: 2 };
  });
  await ok.get('a.bin', 8);
  t.mock.timers.tick(60_000);
  assert.equal(signal.aborted, false, 'timer cleared after completion');
});
