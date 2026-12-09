import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createStreamGuard,
  StreamGuardError,
} from '../../dist/execution/stream-guard.js';

const CAPS = {
  events: 8192,
  textUnits: 16384,
  metadataBytes: 512 * 1024,
  rawBytes: 2 * 1024 * 1024,
};
// The original restrictive M/B: still valid caps (the real-adapter refusals under it are an integration witness).
const RESTRICTIVE = { ...CAPS, metadataBytes: 64 * 1024, rawBytes: 256 * 1024 };
const small = (over = {}) => ({
  events: 10,
  textUnits: 5,
  metadataBytes: 400,
  rawBytes: 1000,
  ...over,
});

/** Source that counts cancels and pulls; parts are produced lazily. */
function makeSource(parts, { cancelDelay } = {}) {
  const log = { pulls: 0, cancels: 0, reasons: [] };
  let index = 0;
  const stream = new ReadableStream(
    {
      pull(controller) {
        log.pulls += 1;
        if (index >= parts.length) return controller.close();
        controller.enqueue(parts[index++]);
      },
      cancel(reason) {
        log.cancels += 1;
        log.reasons.push(reason);
        return cancelDelay
          ? new Promise((resolve) => setTimeout(resolve, cancelDelay))
          : undefined;
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, log };
}

async function run(guard, parts, options = {}) {
  const { stream, log } = makeSource(parts, options);
  let calls = 0;
  const result = await guard.middleware.wrapStream({
    doStream: async () => {
      calls += 1;
      return { stream, response: options.response };
    },
    params: {},
    model: {},
  });
  const seen = [];
  let error;
  const reader = result.stream.getReader();
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      seen.push(next.value);
    }
  } catch (caught) {
    error = caught;
  }
  return { seen, error, log, calls: () => calls };
}

const deltas = (count, text = 'a') =>
  Array.from({ length: count }, () => ({
    type: 'text-delta',
    id: '1',
    delta: text,
  }));
const text = (...d) => [
  { type: 'stream-start', warnings: [] },
  { type: 'text-start', id: '1' },
  ...d,
  { type: 'text-end', id: '1' },
  { type: 'finish', usage: {}, finishReason: {} },
];

test('a stream exactly at every cap passes through untouched', async () => {
  const guard = createStreamGuard(
    small({ events: 8, textUnits: 5, metadataBytes: 1000 }),
  );
  const parts = text(...deltas(1, 'abcde')); // 5 events + 1 delta...
  const { seen, error, log } = await run(guard, parts);
  assert.equal(error, undefined);
  assert.equal(seen.length, parts.length);
  assert.equal(log.cancels, 0);
  assert.equal(guard.state().events, 5);
  assert.equal(guard.state().textUnits, 5);
});

test('event cap: N accepted, N+1 refused before the SDK with one source cancel', async () => {
  const ok = createStreamGuard(small({ events: 5, metadataBytes: 1000 }));
  assert.equal((await run(ok, text(...deltas(1)))).error, undefined);
  const guard = createStreamGuard(small({ events: 5, metadataBytes: 1000 }));
  const { seen, error, log } = await run(guard, text(...deltas(2)));
  assert.ok(error instanceof StreamGuardError);
  assert.equal(error.code, 'event-limit');
  assert.equal(seen.length, 5);
  assert.equal(guard.state().stopReason, 'event-limit');
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
  assert.equal(guard.state().sourceCancels, 1);
});

test('text cap: T code units accepted, one over refused (UTF-16 units, not code points)', async () => {
  const at = createStreamGuard(small({ textUnits: 4, metadataBytes: 1000 }));
  assert.equal(
    (await run(at, text(...deltas(1, '\u{1F600}\u{1F600}')))).error,
    undefined,
  );
  const guard = createStreamGuard(small({ textUnits: 4, metadataBytes: 1000 }));
  const { seen, error, log } = await run(
    guard,
    text(...deltas(1, '\u{1F600}\u{1F600}'), ...deltas(1, 'x')),
  );
  assert.equal(error.code, 'text-limit');
  assert.equal(seen.filter((part) => part.type === 'text-delta').length, 1);
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
});

test('text-delta length counts toward text units, not metadata bytes', async () => {
  const guard = createStreamGuard(
    small({ textUnits: 100, metadataBytes: 1000 }),
  );
  const { error } = await run(
    guard,
    text(...deltas(1, 'a'), ...deltas(1, 'bbbb')),
  );
  assert.equal(error, undefined);
  const shortMeta = guard.state().metadataBytes;
  const shortText = guard.state().textUnits;
  assert.equal(shortText, 5);

  const longer = createStreamGuard(
    small({ textUnits: 100, metadataBytes: 1000 }),
  );
  assert.equal(
    (await run(longer, text(...deltas(1, 'a'), ...deltas(1, 'bbbbbbbb'))))
      .error,
    undefined,
  );
  assert.equal(longer.state().metadataBytes, shortMeta);
  assert.equal(longer.state().textUnits, shortText + 4);
});

test('extra text-delta metadata fields increase metadata accounting', async () => {
  const roomy = { metadataBytes: 10_000, textUnits: 100, rawBytes: 10_000 };
  const base = createStreamGuard(small(roomy));
  const minimal = [
    { type: 'text-start', id: '1' },
    { type: 'text-delta', id: '1', delta: 'a' },
    { type: 'text-end', id: '1' },
  ];
  assert.equal((await run(base, minimal)).error, undefined);
  const baseBytes = base.state().metadataBytes;

  const annotated = createStreamGuard(small(roomy));
  const withMeta = [
    { type: 'text-start', id: '1' },
    {
      type: 'text-delta',
      id: '1',
      delta: 'a',
      providerMetadata: { lane: 'x' },
    },
    { type: 'text-end', id: '1' },
  ];
  assert.equal((await run(annotated, withMeta)).error, undefined);
  assert.equal(annotated.state().textUnits, base.state().textUnits);
  assert.ok(annotated.state().metadataBytes > baseBytes);
});

test('metadata cap: bytes at the limit accepted, one over refused', async () => {
  const part = { type: 'response-metadata', id: 'abc' };
  const bytes = new TextEncoder().encode(JSON.stringify(part)).byteLength;
  const at = createStreamGuard(small({ metadataBytes: bytes, rawBytes: 1000 }));
  assert.equal((await run(at, [part])).error, undefined);
  const guard = createStreamGuard(
    small({ metadataBytes: bytes - 1, rawBytes: 1000 }),
  );
  const { seen, error, log } = await run(guard, [part]);
  assert.equal(error.code, 'metadata-limit');
  assert.equal(seen.length, 0);
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
});

test('response headers count toward the metadata cap', async () => {
  const response = { headers: { a: 'bbbbbbbbbb' } };
  const guard = createStreamGuard(small({ metadataBytes: 10, rawBytes: 1000 }));
  const { stream, log } = makeSource([]);
  await assert.rejects(
    guard.middleware.wrapStream({
      doStream: async () => ({ stream, response }),
      params: {},
      model: {},
    }),
    (error) => error.code === 'metadata-limit',
  );
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
});

test('raw body cap: B accepted, one over stops and cancels the source', async () => {
  const guard = createStreamGuard(
    small({ rawBytes: 100, metadataBytes: 50, events: 10, textUnits: 5 }),
  );
  const { stream, log } = makeSource(text(...deltas(1)));
  const result = await guard.middleware.wrapStream({
    doStream: async () => ({ stream }),
    params: {},
    model: {},
  });
  guard.recordRawBytes(60);
  guard.recordRawBytes(40);
  assert.equal(guard.state().stopReason, undefined);
  guard.recordRawBytes(1);
  assert.equal(guard.state().stopReason, 'raw-body-limit');
  await assert.rejects(
    result.stream.getReader().read(),
    (error) => error.code === 'raw-body-limit',
  );
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
});

test('doStream is called at most once; a second invocation is denied without touching the source', async () => {
  const guard = createStreamGuard(small());
  const first = await run(guard, text(...deltas(1)));
  assert.equal(first.calls(), 1);
  let second = 0;
  await assert.rejects(
    guard.middleware.wrapStream({
      doStream: async () => {
        second += 1;
        return { stream: new ReadableStream() };
      },
      params: {},
      model: {},
    }),
    (error) => error.code === 'second-invocation',
  );
  assert.equal(second, 0);
  assert.equal(guard.state().doStreamCalls, 1);
});

test('reasoning parts pass the guard under the metadata cap and an over-cap reasoning stream is refused', async () => {
  const reasoning = [
    { type: 'reasoning-start', id: 'r' },
    { type: 'reasoning-delta', id: 'r', delta: 'thinking hard about it' },
    { type: 'reasoning-end', id: 'r' },
  ];
  const guard = createStreamGuard(small({ metadataBytes: 1000 }));
  const ok = await run(guard, reasoning);
  assert.equal(ok.error, undefined);
  assert.deepEqual(
    ok.seen.map((part) => part.type),
    reasoning.map((part) => part.type),
  );
  assert.ok(
    guard.state().metadataBytes > 30,
    'reasoning bytes count toward the metadata cap',
  );
  const tight = createStreamGuard(small({ metadataBytes: 60 }));
  assert.equal((await run(tight, reasoning)).error.code, 'metadata-limit');
});

test('tool-call step parts pass the guard and count against the metadata cap', async () => {
  const toolParts = [
    { type: 'tool-input-start', id: 't', toolName: 'n' },
    { type: 'tool-input-delta', id: 't', delta: '{"a"' },
    { type: 'tool-input-end', id: 't' },
    { type: 'tool-call', toolCallId: 't', toolName: 'n', input: '{"a":1}' },
  ];
  const guard = createStreamGuard(small({ metadataBytes: 1000 }));
  const { seen, error } = await run(guard, toolParts);
  assert.equal(error, undefined);
  assert.deepEqual(
    seen.map((part) => part.type),
    toolParts.map((part) => part.type),
  );
  assert.ok(guard.state().metadataBytes > 0);
  const tight = createStreamGuard(small({ metadataBytes: 40 }));
  assert.equal((await run(tight, toolParts)).error.code, 'metadata-limit');
});

test('unsupported parts are refused, including reasoning, one-over reasoning case and multi-ID text', async () => {
  const kinds = [
    { type: 'reasoning-file', mediaType: 'x/y', data: 'AA==' },
    { type: 'tool-result', toolCallId: 't', toolName: 'n', result: {} },
    { type: 'tool-input-error', id: 't', toolName: 'n' },
    { type: 'file', mediaType: 'x/y', data: 'AA==' },
    { type: 'raw', rawValue: 1 },
    { type: 'source', sourceType: 'url', id: 's', url: 'https://x.invalid' },
  ];
  for (const bad of kinds) {
    const guard = createStreamGuard(small({ metadataBytes: 1000 }));
    const { seen, error, log } = await run(guard, [
      { type: 'text-start', id: '1' },
      bad,
      ...deltas(1),
    ]);
    assert.equal(error.code, 'unsupported-part', bad.type);
    assert.deepEqual(
      seen.map((part) => part.type),
      ['text-start'],
    );
    await guard.sourceCancellation();
    assert.equal(log.cancels, 1);
  }
  // a valid stream with exactly one extra unsupported part
  const guard = createStreamGuard(small({ metadataBytes: 1000 }));
  const parts = text(...deltas(1));
  parts.splice(2, 0, {
    type: 'source',
    sourceType: 'url',
    id: 's',
    url: 'https://x.invalid',
  });
  assert.equal((await run(guard, parts)).error.code, 'unsupported-part');
  // multi-ID text
  const multi = createStreamGuard(small({ metadataBytes: 1000 }));
  const result = await run(multi, [
    { type: 'text-start', id: '1' },
    { type: 'text-delta', id: '2', delta: 'x' },
  ]);
  assert.equal(result.error.code, 'unsupported-part');
});

test('sticky stop: later reads fail and no further source reads occur', async () => {
  const guard = createStreamGuard(small({ events: 2, metadataBytes: 1000 }));
  const { stream, log } = makeSource(text(...deltas(3)));
  const result = await guard.middleware.wrapStream({
    doStream: async () => ({ stream }),
    params: {},
    model: {},
  });
  const reader = result.stream.getReader();
  await reader.read();
  await reader.read();
  await assert.rejects(reader.read(), (error) => error.code === 'event-limit');
  const pulls = log.pulls;
  await assert.rejects(reader.read());
  assert.equal(log.pulls, pulls);
  guard.stop('deadline');
  assert.equal(guard.state().stopReason, 'event-limit');
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
});

test('owner stop and downstream cancel each produce exactly one tracked source cancel', async () => {
  const a = createStreamGuard(small());
  const sa = makeSource(text(...deltas(1)), { cancelDelay: 5 });
  await a.middleware.wrapStream({
    doStream: async () => ({ stream: sa.stream }),
    params: {},
    model: {},
  });
  a.stop('stopped');
  a.stop('stopped');
  await a.sourceCancellation();
  assert.equal(sa.log.cancels, 1);

  const b = createStreamGuard(small());
  const sb = makeSource(text(...deltas(1)));
  const result = await b.middleware.wrapStream({
    doStream: async () => ({ stream: sb.stream }),
    params: {},
    model: {},
  });
  await result.stream.cancel('bye');
  await result.stream.cancel('bye');
  assert.equal(sb.log.cancels, 1);
  assert.equal(b.state().stopReason, 'cancelled');
});

test('a stop while doStream is pending cancels the late source before any read', async () => {
  const guard = createStreamGuard(small());
  const { stream, log } = makeSource(text(...deltas(1)));
  let release;
  const pending = guard.middleware.wrapStream({
    doStream: () =>
      new Promise((resolve) => (release = () => resolve({ stream }))),
    params: {},
    model: {},
  });
  guard.stop('deadline');
  release();
  await assert.rejects(pending, (error) => error.code === 'deadline');
  assert.equal(log.cancels, 1);
  assert.equal(log.pulls, 0);
  await assert.rejects(
    guard.middleware.wrapStream({
      doStream: async () => ({ stream }),
      params: {},
      model: {},
    }),
    (error) => error.code === 'second-invocation',
  );
});

test('invalid or unsafe caps are refused with zero SDK calls', () => {
  const bad = [
    { ...CAPS, events: 0 },
    { ...CAPS, textUnits: -1 },
    { ...CAPS, metadataBytes: 1.5 },
    { ...CAPS, rawBytes: Number.NaN },
    { ...CAPS, events: Infinity },
    { ...CAPS, rawBytes: Number.MAX_SAFE_INTEGER + 1 },
    { ...CAPS, textUnits: '10' },
    { ...CAPS, rawBytes: CAPS.textUnits - 1 },
    { ...CAPS, events: CAPS.rawBytes + 1 },
    { ...CAPS, metadataBytes: CAPS.rawBytes + 1 },
    { events: 1, textUnits: 1, metadataBytes: 1 },
  ];
  for (const caps of bad) {
    assert.throws(
      () => createStreamGuard(caps),
      (error) => error.code === 'invalid-caps',
      JSON.stringify(caps),
    );
  }
  assert.doesNotThrow(() => createStreamGuard(CAPS));
  assert.doesNotThrow(() => createStreamGuard(RESTRICTIVE));
});

test('selected profile: 8k code units in token-sized events fit within the caps', async () => {
  const guard = createStreamGuard(CAPS);
  const parts = text(...deltas(2048, 'abcd'));
  const { seen, error } = await run(guard, parts);
  assert.equal(error, undefined);
  assert.equal(seen.length, parts.length);
  assert.equal(guard.state().textUnits, 8192);
});
