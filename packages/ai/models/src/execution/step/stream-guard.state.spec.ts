import assert from 'node:assert/strict';
import { test } from 'vitest';
import type {
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
} from '@ai-sdk/provider';
import { MockLanguageModelV4 } from 'ai/test';
import { StreamGuardError } from './stream-guard.errors.js';
import { StreamGuardState } from './stream-guard.state.js';
import type { StreamGuardCaps } from './stream-guard.types.js';

const small = (over: Partial<StreamGuardCaps> = {}) => ({
  events: 10,
  textUnits: 5,
  metadataBytes: 400,
  rawBytes: 1000,
  ...over,
});
const code = (expected: string) => (error: unknown) =>
  error instanceof StreamGuardError && error.code === expected;
type Response = LanguageModelV4StreamResult['response'];

/** Source that counts cancels and pulls; parts are produced lazily. */
function makeSource(
  parts: readonly LanguageModelV4StreamPart[],
  { cancel }: { cancel?: () => Promise<void> } = {},
) {
  const log = { pulls: 0, cancels: 0, reasons: [] as unknown[] };
  let index = 0;
  const stream = new ReadableStream<LanguageModelV4StreamPart>(
    {
      pull(controller) {
        log.pulls += 1;
        const part = parts[index++];
        if (part === undefined) {
          controller.close();
          return;
        }
        controller.enqueue(part);
      },
      cancel(reason) {
        log.cancels += 1;
        log.reasons.push(reason);
        return cancel?.();
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, log };
}

const wrap = (
  guard: StreamGuardState,
  doStream: () => PromiseLike<LanguageModelV4StreamResult>,
): PromiseLike<LanguageModelV4StreamResult> => {
  const { wrapStream } = guard.middleware;
  assert.ok(wrapStream);
  return wrapStream({
    doStream,
    doGenerate: () => Promise.reject(new Error('unused')),
    params: { prompt: [] },
    model: new MockLanguageModelV4(),
  });
};
const open = (
  guard: StreamGuardState,
  stream: ReadableStream,
  response?: Response,
) =>
  wrap(guard, () => Promise.resolve({ stream, ...(response && { response }) }));

async function run(
  guard: StreamGuardState,
  parts: readonly LanguageModelV4StreamPart[],
) {
  const { stream, log } = makeSource(parts);
  let calls = 0;
  const result = await wrap(guard, () => {
    calls += 1;
    return Promise.resolve({ stream });
  });
  const seen: LanguageModelV4StreamPart[] = [];
  let error: unknown;
  const reader = result.stream.getReader();
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) {
        break;
      }
      seen.push(next.value);
    }
  } catch (caught) {
    error = caught;
  }
  return { seen, error, log, calls: () => calls };
}

const deltas = (count: number, delta = 'a'): LanguageModelV4StreamPart[] =>
  Array.from({ length: count }, () => ({ type: 'text-delta', id: '1', delta }));
const finish: LanguageModelV4StreamPart = {
  type: 'finish',
  usage: {
    inputTokens: {
      total: 1,
      noCache: 1,
      cacheRead: 0,
      cacheWrite: 0,
    },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  },
  finishReason: { unified: 'stop', raw: 'stop' },
};
const text = (
  ...middle: LanguageModelV4StreamPart[]
): LanguageModelV4StreamPart[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'text-start', id: '1' },
  ...middle,
  { type: 'text-end', id: '1' },
  finish,
];
const types = (parts: readonly { type?: unknown }[]) =>
  parts.map((one) => one.type);
const size = (value: object) => Buffer.byteLength(JSON.stringify(value));

test('MOD-29: a stream exactly at every cap passes through untouched', async () => {
  const guard = new StreamGuardState(
    small({ events: 5, textUnits: 5, metadataBytes: 1000 }),
  );
  const parts = text(...deltas(1, 'abcde'));
  const { seen, error, log } = await run(guard, parts);
  assert.equal(error, undefined);
  assert.equal(seen.length, parts.length);
  assert.equal(log.cancels, 0);
  assert.equal(guard.state().events, 5);
  assert.equal(guard.state().textUnits, 5);
});

test('MOD-29: event cap: N accepted, N+1 refused before the SDK with one source cancel', async () => {
  const ok = new StreamGuardState(small({ events: 5, metadataBytes: 1000 }));
  assert.equal((await run(ok, text(...deltas(1)))).error, undefined);
  const guard = new StreamGuardState(small({ events: 5, metadataBytes: 1000 }));
  const { seen, error, log } = await run(guard, text(...deltas(2)));
  assert.ok(code('event-limit')(error));
  assert.equal(seen.length, 5);
  assert.equal(guard.state().stopReason, 'event-limit');
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
  assert.equal(guard.state().sourceCancels, 1);
});

test('MOD-29: text cap: T code units accepted, one over refused (UTF-16 units, not code points)', async () => {
  const at = new StreamGuardState(small({ textUnits: 4, metadataBytes: 1000 }));
  assert.equal(
    (await run(at, text(...deltas(1, '\u{1F600}\u{1F600}')))).error,
    undefined,
  );
  const guard = new StreamGuardState(
    small({ textUnits: 4, metadataBytes: 1000 }),
  );
  const { seen, error, log } = await run(
    guard,
    text(...deltas(1, '\u{1F600}\u{1F600}'), ...deltas(1, 'x')),
  );
  assert.ok(code('text-limit')(error));
  assert.equal(seen.filter((one) => one.type === 'text-delta').length, 1);
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
});

test('MOD-29: text-delta length counts toward text units, not metadata bytes', async () => {
  const measured = async (delta: string) => {
    const guard = new StreamGuardState(
      small({ textUnits: 100, metadataBytes: 1000 }),
    );
    const { error } = await run(
      guard,
      text(...deltas(1, 'a'), ...deltas(1, delta)),
    );
    assert.equal(error, undefined);
    return guard.state();
  };
  const short = await measured('bbbb');
  const long = await measured('bbbbbbbb');
  assert.equal(short.textUnits, 5);
  assert.equal(long.textUnits, short.textUnits + 4);
  assert.equal(long.metadataBytes, short.metadataBytes);
});

test('MOD-29: extra text-delta metadata fields increase metadata accounting', async () => {
  const measured = async (extra: object) => {
    const guard = new StreamGuardState(
      small({ metadataBytes: 10_000, textUnits: 100, rawBytes: 10_000 }),
    );
    const { error } = await run(guard, [
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: 'a', ...extra },
      { type: 'text-end', id: '1' },
    ]);
    assert.equal(error, undefined);
    return guard.state();
  };
  const base = await measured({});
  const annotated = await measured({ providerMetadata: { lane: 'x' } });
  assert.equal(annotated.textUnits, base.textUnits);
  assert.ok(annotated.metadataBytes > base.metadataBytes);
});

test('MOD-29: metadata cap: bytes at the limit accepted, one over refused', async () => {
  const part = { type: 'response-metadata' as const, id: 'abc' };
  const at = new StreamGuardState(small({ metadataBytes: size(part) }));
  assert.equal((await run(at, [part])).error, undefined);
  const guard = new StreamGuardState(small({ metadataBytes: size(part) - 1 }));
  const { seen, error, log } = await run(guard, [part]);
  assert.ok(code('metadata-limit')(error));
  assert.equal(seen.length, 0);
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
});

test('MOD-29: response headers count toward the metadata cap, and the response is passed on', async () => {
  const response = { headers: { a: 'bbbbbbbbbb' } };
  const at = new StreamGuardState(
    small({ metadataBytes: size(response.headers) }),
  );
  const kept = await open(at, makeSource([]).stream, response);
  assert.equal(kept.response, response);
  const guard = new StreamGuardState(
    small({ metadataBytes: size(response.headers) - 1 }),
  );
  const { stream, log } = makeSource([]);
  await assert.rejects(
    Promise.resolve(open(guard, stream, response)),
    code('metadata-limit'),
  );
  assert.equal(log.cancels, 1);
});

test('MOD-29: a response whose headers cannot be measured is refused', async () => {
  const guard = new StreamGuardState(small());
  const { stream, log } = makeSource([]);
  const response = { headers: Object.assign({ a: '' }, { a: 1n }) };
  await assert.rejects(
    Promise.resolve(open(guard, stream, response)),
    code('unmeasurable'),
  );
  assert.equal(log.pulls, 0);
  assert.equal(guard.state().stopReason, 'unmeasurable');
  assert.equal(log.cancels, 1);
});

test('MOD-29: a text part whose metadata cannot be measured stops the stream and cancels the source', async () => {
  const guard = new StreamGuardState(small());
  const { error, log } = await run(guard, [
    {
      type: 'text-delta',
      id: '1',
      delta: 'a',
      providerMetadata: { x: Object.assign({ y: '' }, { y: 1n }) },
    },
  ]);
  assert.ok(code('unmeasurable')(error));
  assert.equal(guard.state().stopReason, 'unmeasurable');
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
});

test('MOD-29: a part that cannot be measured stops the stream and cancels the source', async () => {
  const guard = new StreamGuardState(small());
  const { error, log } = await run(guard, [
    Object.assign({ type: 'response-metadata' as const, id: '' }, { id: 1n }),
  ]);
  assert.ok(code('unmeasurable')(error));
  assert.equal(guard.state().stopReason, 'unmeasurable');
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
});

test('MOD-29: raw body cap: B accepted, one over stops and cancels the source', async () => {
  const guard = new StreamGuardState(
    small({ rawBytes: 100, metadataBytes: 50, events: 10, textUnits: 5 }),
  );
  const { stream, log } = makeSource(text(...deltas(1)));
  const result = await open(guard, stream);
  guard.recordRawBytes(60);
  guard.recordRawBytes(40);
  assert.equal(guard.state().stopReason, undefined);
  guard.recordRawBytes(1);
  assert.equal(guard.state().stopReason, 'raw-body-limit');
  assert.equal(guard.state().rawBytes, 101);
  await assert.rejects(
    result.stream.getReader().read(),
    code('raw-body-limit'),
  );
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
});

test('MOD-29: an unmeasurable raw byte count stops the stream and a later invocation is refused as stopped', async () => {
  for (const bytes of [-1, 1.5, Number.NaN]) {
    const guard = new StreamGuardState(small());
    guard.recordRawBytes(bytes);
    assert.equal(guard.state().stopReason, 'unmeasurable');
    assert.equal(guard.state().rawBytes, 0);
    let invoked = 0;
    await assert.rejects(
      Promise.resolve(
        wrap(guard, () => {
          invoked += 1;
          return Promise.reject(new Error('must not be called'));
        }),
      ),
      code('unmeasurable'),
    );
    assert.equal(invoked, 0);
  }
});

test('MOD-11: doStream is called at most once; a second invocation is denied without touching the source', async () => {
  const guard = new StreamGuardState(small());
  const first = await run(guard, text(...deltas(1)));
  assert.equal(first.calls(), 1);
  let second = 0;
  await assert.rejects(
    Promise.resolve(
      wrap(guard, () => {
        second += 1;
        return Promise.resolve({ stream: new ReadableStream() });
      }),
    ),
    code('second-invocation'),
  );
  assert.equal(second, 0);
  assert.equal(guard.state().doStreamCalls, 1);
});

test('MOD-29: reasoning parts pass the guard under the metadata cap and an over-cap reasoning stream is refused', async () => {
  const reasoning: LanguageModelV4StreamPart[] = [
    { type: 'reasoning-start', id: 'r' },
    { type: 'reasoning-delta', id: 'r', delta: 'thinking hard about it' },
    { type: 'reasoning-end', id: 'r' },
  ];
  const guard = new StreamGuardState(small({ metadataBytes: 1000 }));
  const ok = await run(guard, reasoning);
  assert.equal(ok.error, undefined);
  assert.deepEqual(types(ok.seen), types(reasoning));
  assert.ok(
    guard.state().metadataBytes > 30,
    'reasoning bytes count toward the metadata cap',
  );
  const tight = new StreamGuardState(small({ metadataBytes: 60 }));
  assert.ok(code('metadata-limit')((await run(tight, reasoning)).error));
});

test('MOD-29: tool-call step parts pass the guard and count against the metadata cap', async () => {
  const toolParts: LanguageModelV4StreamPart[] = [
    { type: 'tool-input-start', id: 't', toolName: 'n' },
    { type: 'tool-input-delta', id: 't', delta: '{"a"' },
    { type: 'tool-input-end', id: 't' },
    { type: 'tool-call', toolCallId: 't', toolName: 'n', input: '{"a":1}' },
  ];
  const guard = new StreamGuardState(small({ metadataBytes: 1000 }));
  const { seen, error } = await run(guard, toolParts);
  assert.equal(error, undefined);
  assert.deepEqual(types(seen), types(toolParts));
  assert.ok(guard.state().metadataBytes > 0);
  const tight = new StreamGuardState(small({ metadataBytes: 40 }));
  assert.ok(code('metadata-limit')((await run(tight, toolParts)).error));
});

const source: LanguageModelV4StreamPart = {
  type: 'source',
  sourceType: 'url',
  id: 's',
  url: 'https://x.invalid',
};

test('MOD-29: unsupported parts are refused, including reasoning, one-over reasoning case and multi-ID text', async () => {
  const file = { type: 'data' as const, data: 'AA==' };
  const kinds: LanguageModelV4StreamPart[] = [
    { type: 'reasoning-file', mediaType: 'x/y', data: file },
    { type: 'tool-result', toolCallId: 't', toolName: 'n', result: 1 },
    { type: 'tool-approval-request', approvalId: 'a', toolCallId: 't' },
    { type: 'file', mediaType: 'x/y', data: file },
    { type: 'raw', rawValue: 1 },
    source,
  ];
  for (const bad of kinds) {
    const guard = new StreamGuardState(small({ metadataBytes: 1000 }));
    const { seen, error, log } = await run(guard, [
      { type: 'text-start', id: '1' },
      bad,
      ...deltas(1),
    ]);
    assert.ok(code('unsupported-part')(error), bad.type);
    assert.deepEqual(types(seen), ['text-start']);
    await guard.sourceCancellation();
    assert.equal(log.cancels, 1);
  }
  // a valid stream with exactly one extra unsupported part
  const parts = text(...deltas(1));
  parts.splice(2, 0, source);
  const extra = new StreamGuardState(small({ metadataBytes: 1000 }));
  assert.ok(code('unsupported-part')((await run(extra, parts)).error));
  // multi-ID text
  const multi = new StreamGuardState(small({ metadataBytes: 1000 }));
  const result = await run(multi, [
    { type: 'text-start', id: '1' },
    { type: 'text-delta', id: '2', delta: 'x' },
  ]);
  assert.ok(code('unsupported-part')(result.error));
});

test('MOD-29: each part is offered to the observer before it is admitted, a refused one too', async () => {
  const observed: unknown[] = [];
  const guard = new StreamGuardState(small(), (part) =>
    observed.push(part.type),
  );
  await run(guard, [{ type: 'stream-start', warnings: [] }, source]);
  assert.deepEqual(observed, ['stream-start', 'source']);
});

test('MOD-29: sticky stop: later reads fail and no further source reads occur', async () => {
  const guard = new StreamGuardState(small({ events: 2, metadataBytes: 1000 }));
  const { stream, log } = makeSource(text(...deltas(3)));
  const reader = (await open(guard, stream)).stream.getReader();
  await reader.read();
  await reader.read();
  await assert.rejects(reader.read(), code('event-limit'));
  const pulls = log.pulls;
  await assert.rejects(reader.read());
  assert.equal(log.pulls, pulls);
  guard.stop('stopped');
  assert.equal(guard.state().stopReason, 'event-limit');
  await guard.sourceCancellation();
  assert.equal(log.cancels, 1);
});

test('MOD-30: an owner stop between reads fails the next read without pulling the source', async () => {
  const guard = new StreamGuardState(small());
  const { stream, log } = makeSource(text(...deltas(1)));
  const reader = (await open(guard, stream)).stream.getReader();
  await reader.read();
  guard.stop();
  await assert.rejects(reader.read(), code('stopped'));
  assert.equal(log.pulls, 1);
});

test('MOD-30: owner stop and downstream cancel each produce exactly one tracked source cancel', async () => {
  const a = new StreamGuardState(small());
  let release = (): void => undefined;
  const acknowledged = new Promise<void>((resolve) => {
    release = resolve;
  });
  const sa = makeSource(text(...deltas(1)), { cancel: () => acknowledged });
  await open(a, sa.stream);
  a.stop('stopped');
  a.stop('stopped');
  assert.ok(code('stopped')(sa.log.reasons[0]));
  let done = false;
  const cancellation = a.sourceCancellation()?.then(() => {
    done = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(done, false);
  release();
  await cancellation;
  assert.equal(sa.log.cancels, 1);

  const b = new StreamGuardState(small());
  const sb = makeSource(text(...deltas(1)));
  const result = await open(b, sb.stream);
  await result.stream.cancel('bye');
  await result.stream.cancel('bye');
  assert.equal(sb.log.cancels, 1);
  assert.equal(b.state().stopReason, 'cancelled');
});

test('MOD-30: a stop while doStream is pending cancels the late source before any read', async () => {
  const guard = new StreamGuardState(small());
  const { stream, log } = makeSource(text(...deltas(1)));
  let release = (): void => undefined;
  const pending = wrap(
    guard,
    () =>
      new Promise((resolve) => {
        release = () => {
          resolve({ stream });
        };
      }),
  );
  guard.stop();
  release();
  await assert.rejects(Promise.resolve(pending), code('stopped'));
  assert.equal(log.cancels, 1);
  assert.equal(log.pulls, 0);
  await assert.rejects(
    Promise.resolve(open(guard, stream)),
    code('second-invocation'),
  );
});

test('MOD-29: the caps are copied when the guard is made', async () => {
  const caps = small({ events: 1 });
  const guard = new StreamGuardState(caps);
  caps.events = 10;
  assert.ok(code('event-limit')((await run(guard, text())).error));
});

test('MOD-29: selected profile: 8k code units in token-sized events fit within the caps', async () => {
  const guard = new StreamGuardState({
    events: 8192,
    textUnits: 16384,
    metadataBytes: 512 * 1024,
    rawBytes: 2 * 1024 * 1024,
  });
  const parts = text(...deltas(2048, 'abcd'));
  const { seen, error } = await run(guard, parts);
  assert.equal(error, undefined);
  assert.equal(seen.length, parts.length);
  assert.equal(guard.state().textUnits, 8192);
});
