import { setImmediate } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';
import {
  CAPS,
  END,
  FILE,
  guardedSource,
  makeDelta,
  makeText,
  METADATA,
  REASONING,
  SOURCE,
  START,
  TOOL_CALL,
  UNMEASURABLE,
} from '../../../test/fixtures/guarded-source.js';
import type { Part } from '../../../test/fixtures/guarded-source.js';
import { StreamGuardError } from './stream-guard.errors.js';
import { StreamGuardState } from './stream-guard.state.js';

test('MOD-29 a stream exactly at every cap passes untouched', async () => {
  const parts = makeText('abcde');
  const { streamGuardState, source, readAll } = guardedSource({
    caps: { events: 5, textUnits: 5, metadataBytes: 316 },
    parts,
  });

  const read = await readAll();

  expect(read).toStrictEqual({ seen: parts, error: undefined });
  expect(source.cancels).toStrictEqual([]);
  expect(streamGuardState.state()).toStrictEqual({
    stopReason: undefined,
    doStreamCalls: 1,
    sourceCancels: 0,
    events: 5,
    textUnits: 5,
    metadataBytes: 316,
    rawBytes: 0,
  });
});

// Two emoji are 4 UTF-16 code units and 2 code points.
test.each([
  {
    code: 'event_limit',
    caps: { events: 5 },
    parts: makeText('a', 'b'),
    passed: 5,
  },
  {
    code: 'text_limit',
    caps: { textUnits: 4 },
    parts: makeText('\u{1F600}\u{1F600}', 'x'),
    passed: 3,
  },
  {
    code: 'metadata_limit',
    caps: { metadataBytes: 38 },
    parts: [METADATA],
    passed: 0,
  },
  {
    code: 'metadata_limit',
    caps: { metadataBytes: 135 },
    parts: REASONING,
    passed: 2,
  },
  {
    code: 'metadata_limit',
    caps: { metadataBytes: 209 },
    parts: TOOL_CALL,
    passed: 3,
  },
] as const)(
  'MOD-29 MOD-124 MOD-125 a part over $caps is not handed on, and ends the stream as $code with one source cancel',
  async ({ code, caps, parts, passed }) => {
    const { streamGuardState, source, readAll } = guardedSource({
      caps,
      parts,
    });

    const read = await readAll();

    const error = new StreamGuardError(code);
    expect(read).toStrictEqual({ seen: parts.slice(0, passed), error });
    expect(source.cancels).toStrictEqual([error]);
    expect(streamGuardState.state()).toMatchObject({
      stopReason: code,
      sourceCancels: 1,
    });
  },
);

test.each([
  {
    kind: 'text',
    caps: { textUnits: 4 },
    parts: makeText('\u{1F600}\u{1F600}'),
  },
  { kind: 'metadata', caps: { metadataBytes: 39 }, parts: [METADATA] },
  { kind: 'reasoning', caps: { metadataBytes: 136 }, parts: REASONING },
  { kind: 'tool call', caps: { metadataBytes: 210 }, parts: TOOL_CALL },
])('MOD-29 $kind exactly at its cap passes', async ({ caps, parts }) => {
  const { readAll } = guardedSource({ caps, parts });

  const read = await readAll();

  expect(read).toStrictEqual({ seen: parts, error: undefined });
});

test.each([
  { delta: makeDelta('bbbb'), textUnits: 4, metadataBytes: 30 },
  { delta: makeDelta('bbbbbbbb'), textUnits: 8, metadataBytes: 30 },
  {
    delta: { ...makeDelta('bbbb'), providerMetadata: { lane: { a: 'x' } } },
    textUnits: 4,
    metadataBytes: 68,
  },
])(
  'MOD-29 a delta counts $textUnits text units and, for all but its text, $metadataBytes metadata bytes',
  async ({ delta, textUnits, metadataBytes }) => {
    const { streamGuardState, readAll } = guardedSource({
      caps: { textUnits: 100 },
      parts: [delta],
    });

    await readAll();

    expect(streamGuardState.state()).toMatchObject({
      textUnits,
      metadataBytes,
    });
  },
);

test('MOD-29 response headers at the metadata cap are passed on', async () => {
  const headers = { a: 'bbbbbbbbbb' };
  const { open } = guardedSource({ caps: { metadataBytes: 18 }, headers });

  const opened = await open();

  expect(opened.response).toStrictEqual({ headers });
});

test.each([
  { code: 'metadata_limit', headers: { a: 'bbbbbbbbbbb' } },
  { code: 'unmeasurable', headers: UNMEASURABLE },
] as const)(
  'MOD-29 MOD-124 MOD-169 response headers refused as $code cancel the unread source once',
  async ({ code, headers }) => {
    const { streamGuardState, source, open } = guardedSource({
      caps: { metadataBytes: 18 },
      headers,
    });

    const error = new StreamGuardError(code);
    await expect(open()).rejects.toThrow(error);

    expect(source).toStrictEqual({ opens: 1, pulls: 0, cancels: [error] });
    expect(streamGuardState.state().stopReason).toBe(code);
  },
);

test.each([
  {
    place: 'a text part',
    part: { ...makeDelta('a'), providerMetadata: { x: UNMEASURABLE } },
  },
  {
    place: 'another part',
    part: Object.assign({ ...METADATA }, { id: 1n }),
  },
])(
  'MOD-169 $place that cannot be measured ends the stream with one source cancel',
  async ({ part }) => {
    const { streamGuardState, source, readAll } = guardedSource({
      parts: [part],
    });

    const read = await readAll();

    const error = new StreamGuardError('unmeasurable');
    expect(read).toStrictEqual({ seen: [], error });
    expect(source.cancels).toStrictEqual([error]);
    expect(streamGuardState.state().stopReason).toBe('unmeasurable');
  },
);

test.each<{ kind: string; part: Part }>([
  {
    kind: 'reasoning file',
    part: { type: 'reasoning-file', mediaType: 'x/y', data: FILE },
  },
  {
    kind: 'tool result',
    part: { type: 'tool-result', toolCallId: 't', toolName: 'n', result: 1 },
  },
  {
    kind: 'tool approval',
    part: { type: 'tool-approval-request', approvalId: 'a', toolCallId: 't' },
  },
  { kind: 'file', part: { type: 'file', mediaType: 'x/y', data: FILE } },
  { kind: 'raw part', part: { type: 'raw', rawValue: 1 } },
  { kind: 'source', part: SOURCE },
  { kind: 'second text', part: { type: 'text-delta', id: '2', delta: 'x' } },
])(
  'MOD-169 a $kind amid a text ends the stream with one source cancel',
  async ({ part }) => {
    const { source, readAll } = guardedSource({
      parts: [START, part, makeDelta('a'), END],
    });

    const read = await readAll();

    const error = new StreamGuardError('unsupported_part');
    expect(read).toStrictEqual({ seen: [START], error });
    expect(source.cancels).toStrictEqual([error]);
  },
);

test('MOD-29 raw bytes up to the cap do not stop the stream', () => {
  const { streamGuardState } = guardedSource({ caps: { rawBytes: 100 } });

  streamGuardState.recordRawBytes(60);
  streamGuardState.recordRawBytes(40);

  expect(streamGuardState.state()).toMatchObject({
    stopReason: undefined,
    rawBytes: 100,
  });
});

test('MOD-29 MOD-124 MOD-125 a raw byte over the cap ends the stream with one source cancel', async () => {
  const { streamGuardState, source, open } = guardedSource({
    caps: { rawBytes: 100 },
  });
  const reader = (await open()).stream.getReader();
  streamGuardState.recordRawBytes(100);

  streamGuardState.recordRawBytes(1);

  const error = new StreamGuardError('raw_body_limit');
  await expect(reader.read()).rejects.toThrow(error);
  expect(source.cancels).toStrictEqual([error]);
  expect(streamGuardState.state().rawBytes).toBe(101);
});

test.each([{ bytes: -1 }, { bytes: 1.5 }, { bytes: Number.NaN }])(
  'MOD-29 a raw count of $bytes bytes stops the guard, which then opens no source',
  async ({ bytes }) => {
    const { streamGuardState, source, open } = guardedSource();

    streamGuardState.recordRawBytes(bytes);

    await expect(open()).rejects.toThrow(new StreamGuardError('unmeasurable'));
    expect(source.opens).toBe(0);
    expect(streamGuardState.state()).toMatchObject({
      stopReason: 'unmeasurable',
      rawBytes: 0,
    });
  },
);

test('MOD-11 a second invocation is refused without opening the source again', async () => {
  const { streamGuardState, source, open, readAll } = guardedSource();
  await readAll();

  const second = open();

  await expect(second).rejects.toThrow(
    new StreamGuardError('second_invocation'),
  );
  expect(source.opens).toBe(1);
  expect(streamGuardState.state().doStreamCalls).toBe(1);
});

test('MOD-119 each part is offered to the observer before it is admitted, a refused one too', async () => {
  const onPart = vi.fn();
  const { readAll } = guardedSource({ parts: [START, SOURCE], onPart });

  await readAll();

  expect(onPart.mock.calls).toStrictEqual([[START], [SOURCE]]);
});

test('MOD-29 MOD-124 a stopped stream reads its source no more, and keeps its reason and its one cancel', async () => {
  const { streamGuardState, source, open } = guardedSource({
    caps: { events: 1 },
  });
  const reader = (await open()).stream.getReader();
  await reader.read();
  const error = new StreamGuardError('event_limit');
  await expect(reader.read()).rejects.toThrow(error);

  streamGuardState.stop('stopped');

  await expect(reader.read()).rejects.toThrow(error);
  expect(streamGuardState.state().stopReason).toBe('event_limit');
  expect(source).toStrictEqual({ opens: 1, pulls: 2, cancels: [error] });
});

test('MOD-30 a stop between reads fails the next read without reading the source', async () => {
  const { streamGuardState, source, open } = guardedSource();
  const reader = (await open()).stream.getReader();
  await reader.read();

  streamGuardState.stop();

  await expect(reader.read()).rejects.toThrow(new StreamGuardError('stopped'));
  expect(source.pulls).toBe(1);
});

test('MOD-30 MOD-124 stops cancel the source once, acknowledged only when the source is', async () => {
  let release = (): void => undefined;
  const acknowledged = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { streamGuardState, source, open } = guardedSource({
    acknowledge: () => acknowledged,
  });
  await open();
  streamGuardState.stop();
  streamGuardState.stop();
  const cancellation = streamGuardState.sourceCancellation();

  const before = await Promise.race([
    cancellation,
    setImmediate('unacknowledged'),
  ]);
  release();

  await expect(cancellation).resolves.toBeUndefined();
  expect(before).toBe('unacknowledged');
  expect(source.cancels).toStrictEqual([new StreamGuardError('stopped')]);
});

test('MOD-124 a reader that cancels twice cancels the source once', async () => {
  const { streamGuardState, source, open } = guardedSource();
  const { stream } = await open();

  await stream.cancel('bye');
  await stream.cancel('bye');

  expect(source.cancels).toStrictEqual([new StreamGuardError('cancelled')]);
  expect(streamGuardState.state().stopReason).toBe('cancelled');
});

test('MOD-11 MOD-30 a stop while the source opens cancels it unread, and it is not opened again', async () => {
  let release = (): void => undefined;
  const opening = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { streamGuardState, source, open } = guardedSource({
    opening,
  });
  const opened = open();

  streamGuardState.stop();
  release();

  const error = new StreamGuardError('stopped');
  await expect(opened).rejects.toThrow(error);
  expect(source).toStrictEqual({ opens: 1, pulls: 0, cancels: [error] });
  await expect(open()).rejects.toThrow(
    new StreamGuardError('second_invocation'),
  );
});

test('MOD-29 the caps are those the guard was made with', () => {
  const caps = { ...CAPS };
  const streamGuardState = new StreamGuardState(caps);

  caps.rawBytes = 5000;
  streamGuardState.recordRawBytes(1001);

  expect(streamGuardState.state().stopReason).toBe('raw_body_limit');
});

test("MOD-29 8k text units in token-sized deltas pass the worker's caps", async () => {
  const parts = makeText(...Array.from({ length: 2048 }, () => 'abcd'));
  const { streamGuardState, readAll } = guardedSource({
    caps: {
      events: 8192,
      textUnits: 16_384,
      metadataBytes: 512 * 1024,
      rawBytes: 2 * 1024 * 1024,
    },
    parts,
  });

  const { seen, error } = await readAll();

  expect(error).toBeUndefined();
  expect(seen).toHaveLength(2052);
  expect(streamGuardState.state().textUnits).toBe(8192);
});
