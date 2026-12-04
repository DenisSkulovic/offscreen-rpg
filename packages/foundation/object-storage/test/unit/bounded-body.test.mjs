import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import {
  maximumObjectBytes,
  ObjectStorageError,
  S3ObjectStorage,
} from '../../dist/index.js';

// Bounded GET proof (PROOF A): real SDK command objects, injected send, lazy Node Readable bodies.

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

test('known and unknown length reads return exact bytes in an exact-size backing buffer', async () => {
  for (const n of [0, 1, 2, 3, 10, 257]) {
    const bytes = sample(n);
    for (const declared of [n, undefined]) {
      const out = await storage(() => ({
        Body: body(bytes),
        ContentLength: declared,
      })).get('a.bin', 4096);
      assert.deepEqual(out, bytes);
      assert.equal(out.byteOffset, 0);
      assert.equal(
        out.buffer.byteLength,
        out.byteLength,
        `exact backing for n=${n} declared=${declared}`,
      );
    }
  }
});

test('cap boundaries: at cap succeeds, one past cap is too-large for known and unknown lengths', async () => {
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
  for (const bad of [0, -1, 1.5, maximumObjectBytes + 1]) {
    await assert.rejects(
      () => storage(() => ({ Body: body(bytes) })).get('a.bin', bad),
      code('too-large'),
    );
  }
});

test('invalid declared lengths, truncation and overrun are unavailable and destroy the body', async () => {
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

test('absent, unsupported and non-byte bodies are unavailable', async () => {
  for (const Body of [
    undefined,
    null,
    'text',
    new Uint8Array(2),
    { [Symbol.asyncIterator]() {} },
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

test('a body error named NoSuchKey stays unavailable, never missing', async () => {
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

test('abort while the body is stalled destroys it and rejects only after settlement', async () => {
  const stalled = new Readable({ read() {} });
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

test('abort that lands before the body listener is installed is still honoured', async () => {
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

test('pre-aborted calls never dispatch', async () => {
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

test('caller abort while send is pending waits for the handler to settle', async () => {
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

test('the 30 second deadline aborts the combined signal and the timer is cleared on success', async (t) => {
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
