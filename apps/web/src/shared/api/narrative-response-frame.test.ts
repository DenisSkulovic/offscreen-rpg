// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  beginNarrativeResponseFrame,
  type NarrativeResponseCap,
} from './narrative-response-frame';

const encode = (text: string) => new TextEncoder().encode(text);
const CAPS: readonly NarrativeResponseCap[] = [1024, 131072, 196608];
const framing = { ok: false, reason: 'framing' };
const size = { ok: false, reason: 'size' };

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** Microtask-only flush; no timers. */
async function flush() {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

type SourceOptions = {
  chunks?: unknown[];
  /** After the chunks, leave the pending read unresolved. */
  hang?: boolean;
  /** The first pull errors the stream. */
  errorOnPull?: boolean;
  /** Underlying-source cancel behavior. */
  cancel?: () => Promise<void> | void;
  events?: string[];
};

/** highWaterMark 0: pull runs only for an actual reader.read(), never as prefetch. */
function makeSource(options: SourceOptions = {}) {
  const chunks = options.chunks ?? [];
  const state = {
    pulls: 0,
    cancels: 0,
    index: 0,
    pullEntered: deferred(),
    cancelEntered: deferred(),
  };
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        state.pulls += 1;
        options.events?.push('pull');
        state.pullEntered.resolve();
        if (options.errorOnPull) {
          controller.error(new Error('secret-stream-failure'));
          return;
        }
        if (state.index < chunks.length) {
          controller.enqueue(chunks[state.index++] as Uint8Array);
        } else if (options.hang) {
          return new Promise<void>(() => undefined);
        } else {
          controller.close();
        }
      },
      cancel() {
        state.cancels += 1;
        state.cancelEntered.resolve();
        return options.cancel?.();
      },
    },
    { highWaterMark: 0 },
  );
  return { body, state };
}

function split(bytes: Uint8Array, size: number): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += size)
    out.push(bytes.subarray(at, at + size));
  return out;
}

function tracker<T>(promise: Promise<T>) {
  const flag = { done: false };
  void promise.then(
    () => (flag.done = true),
    () => (flag.done = true),
  );
  return flag;
}

describe('beginNarrativeResponseFrame', () => {
  it('decodes fragmented compact JSON with split multibyte UTF-8 and never cancels an ordinary end', async () => {
    const value = { a: 'é世😀', b: [1, 2], c: null };
    const bytes = encode(JSON.stringify(value));
    for (const width of [1, 3]) {
      const chunks = split(bytes, width);
      const events: string[] = [];
      const { body, state } = makeSource({ chunks, events });
      const read = beginNarrativeResponseFrame(
        body,
        1024,
        new AbortController().signal,
        () => events.push('checkpoint'),
      );
      await expect(read.result).resolves.toEqual({ ok: true, value });
      await expect(read.settled).resolves.toBe('settled');
      expect(body.locked).toBe(false);
      expect(state.cancels).toBe(0);
      expect(events).toEqual([
        'checkpoint',
        ...chunks.flatMap(() => ['pull', 'checkpoint']),
        'pull',
        'checkpoint',
        'checkpoint',
      ]);
    }
  });

  it.each(CAPS)(
    'cap %i: exact literal succeeds, one byte over is a size refusal',
    async (cap) => {
      const chunk = cap === 1024 ? 300 : 4096;
      const exact = `"${'a'.repeat(cap - 2)}"`;
      const okSource = makeSource({ chunks: split(encode(exact), chunk) });
      const okRead = beginNarrativeResponseFrame(
        okSource.body,
        cap,
        new AbortController().signal,
      );
      await expect(okRead.result).resolves.toEqual({
        ok: true,
        value: 'a'.repeat(cap - 2),
      });
      await expect(okRead.settled).resolves.toBe('settled');
      expect(okSource.state.cancels).toBe(0);

      const over = `"${'a'.repeat(cap - 1)}"`;
      expect(encode(over).byteLength).toBe(cap + 1);
      const overSource = makeSource({ chunks: split(encode(over), chunk) });
      const overRead = beginNarrativeResponseFrame(
        overSource.body,
        cap,
        new AbortController().signal,
      );
      await expect(overRead.result).resolves.toEqual(size);
      await expect(overRead.settled).resolves.toBe('settled');
      // The refusing chunk is the last read: no read after overflow.
      expect(overSource.state.pulls).toBe(Math.floor(cap / chunk) + 1);
      expect(overSource.state.cancels).toBe(1);
      expect(overSource.body.locked).toBe(false);
    },
  );

  it('maps null body, invalid cap, invalid chunk and stream error to framing without leaking', async () => {
    const signal = new AbortController().signal;

    const nullRead = beginNarrativeResponseFrame(null, 1024, signal);
    await expect(nullRead.result).resolves.toEqual(framing);
    await expect(nullRead.settled).resolves.toBe('settled');

    const badCap = makeSource({ chunks: [encode('{}')] });
    const capRead = beginNarrativeResponseFrame(
      badCap.body,
      2048 as unknown as NarrativeResponseCap,
      signal,
    );
    await expect(capRead.result).resolves.toEqual(framing);
    await expect(capRead.settled).resolves.toBe('settled');
    expect(badCap.state.pulls).toBe(0);
    expect(badCap.state.cancels).toBe(1);

    const badChunk = makeSource({ chunks: ['not-bytes'] });
    const chunkRead = beginNarrativeResponseFrame(badChunk.body, 1024, signal);
    await expect(chunkRead.result).resolves.toEqual(framing);
    await expect(chunkRead.settled).resolves.toBe('settled');
    expect(badChunk.state.cancels).toBe(1);

    const errored = makeSource({ errorOnPull: true });
    const errorRead = beginNarrativeResponseFrame(errored.body, 1024, signal);
    const result = await errorRead.result;
    expect(result).toEqual(framing);
    expect(JSON.stringify(result)).not.toContain('secret');
    // The errored stream cannot be cancelled: cleanup failure is reported, lock released.
    await expect(errorRead.settled).resolves.toBe('cleanup-failed');
    expect(errored.body.locked).toBe(false);
  });

  it('never cancels or unlocks a foreign-locked body', async () => {
    const { body, state } = makeSource({ chunks: [encode('{}')] });
    const foreign = body.getReader();
    const read = beginNarrativeResponseFrame(
      body,
      1024,
      new AbortController().signal,
    );
    await expect(read.result).resolves.toEqual(framing);
    await expect(read.settled).resolves.toBe('cleanup-failed');
    expect(body.locked).toBe(true);
    expect(state.cancels).toBe(0);
    expect(state.pulls).toBe(0);
    foreign.releaseLock();
  });

  it.each([
    ['whitespace', encode('{"a": 1}')],
    ['duplicate keys', encode('{"a":1,"a":2}')],
    ['invalid UTF-8', new Uint8Array([0x22, 0xc3, 0x28, 0x22])],
    ['BOM', new Uint8Array([0xef, 0xbb, 0xbf, ...encode('{}')])],
  ])('framing refusal from the actual 01 decoder: %s', async (_name, bytes) => {
    const { body, state } = makeSource({ chunks: split(bytes, 2) });
    const read = beginNarrativeResponseFrame(
      body,
      1024,
      new AbortController().signal,
    );
    await expect(read.result).resolves.toEqual(framing);
    await expect(read.settled).resolves.toBe('settled');
    expect(state.cancels).toBe(0);
  });

  it('rejects a pre-aborted signal with AbortError and no checkpoint or read', async () => {
    const controller = new AbortController();
    controller.abort(new Error('arbitrary-reason'));
    const { body, state } = makeSource({ chunks: [encode('{}')] });
    let checkpoints = 0;
    const read = beginNarrativeResponseFrame(
      body,
      1024,
      controller.signal,
      () => {
        checkpoints += 1;
      },
    );
    await expect(read.result).rejects.toMatchObject({
      name: 'AbortError',
      message: 'Aborted',
    });
    await expect(read.settled).resolves.toBe('settled');
    expect(checkpoints).toBe(0);
    expect(state.pulls).toBe(0);
    expect(state.cancels).toBe(1);
    expect(body.locked).toBe(false);
  });

  it('abort during a pending read cancels once and reads no further', async () => {
    const controller = new AbortController();
    const { body, state } = makeSource({ hang: true });
    let checkpoints = 0;
    const read = beginNarrativeResponseFrame(
      body,
      1024,
      controller.signal,
      () => {
        checkpoints += 1;
      },
    );
    await state.pullEntered.promise;
    controller.abort(new Error('arbitrary-reason'));
    await expect(read.result).rejects.toMatchObject({ name: 'AbortError' });
    await expect(read.settled).resolves.toBe('settled');
    expect(state.pulls).toBe(1);
    expect(state.cancels).toBe(1);
    expect(checkpoints).toBe(1);
    expect(body.locked).toBe(false);
  });

  it('logical abort rejects while the deferred underlying cancel is still pending', async () => {
    const release = deferred();
    const controller = new AbortController();
    const { body, state } = makeSource({
      hang: true,
      cancel: () => release.promise,
    });
    const read = beginNarrativeResponseFrame(body, 1024, controller.signal);
    const settled = tracker(read.settled);
    await state.pullEntered.promise; // the actual read is pending
    controller.abort();
    await expect(read.result).rejects.toMatchObject({ name: 'AbortError' });
    await state.cancelEntered.promise; // the actual cancel was entered
    await flush();
    expect(settled.done).toBe(false);
    expect(body.locked).toBe(true);
    release.resolve();
    await expect(read.settled).resolves.toBe('settled');
    expect(body.locked).toBe(false);
    expect(state.cancels).toBe(1);
  });

  it('size refusal arrives before a deferred cancel; settlement waits for its release', async () => {
    const release = deferred();
    const { body, state } = makeSource({
      chunks: [new Uint8Array(1025)],
      cancel: () => release.promise,
    });
    try {
      const read = beginNarrativeResponseFrame(
        body,
        1024,
        new AbortController().signal,
      );
      const settled = tracker(read.settled);
      await expect(read.result).resolves.toEqual(size);
      await state.cancelEntered.promise;
      await flush();
      expect(settled.done).toBe(false);
      expect(body.locked).toBe(true);
      expect(state.pulls).toBe(1);
      release.resolve();
      await expect(read.settled).resolves.toBe('settled');
      expect(body.locked).toBe(false);
      expect(state.cancels).toBe(1);
      expect(state.pulls).toBe(1);
    } finally {
      release.resolve();
    }
  });

  it('keeps the logical result when the underlying cancel rejects and reports cleanup-failed', async () => {
    const { body, state } = makeSource({
      chunks: [new Uint8Array(1025)],
      cancel: () => Promise.reject(new Error('cancel-failed')),
    });
    const read = beginNarrativeResponseFrame(
      body,
      1024,
      new AbortController().signal,
    );
    await expect(read.result).resolves.toEqual(size);
    await expect(read.settled).resolves.toBe('cleanup-failed');
    expect(body.locked).toBe(false);
    expect(state.cancels).toBe(1);
  });

  it('rejects the exact checkpoint error before the first read', async () => {
    const failure = new Error('owner-changed');
    const { body, state } = makeSource({ chunks: [encode('{}')] });
    const read = beginNarrativeResponseFrame(
      body,
      1024,
      new AbortController().signal,
      () => {
        throw failure;
      },
    );
    await expect(read.result).rejects.toBe(failure);
    await expect(read.settled).resolves.toBe('settled');
    expect(state.pulls).toBe(0);
    expect(state.cancels).toBe(1);
    expect(body.locked).toBe(false);
  });

  it('rejects the exact checkpoint error after a delivered chunk without further reads', async () => {
    const failure = new Error('owner-changed');
    let calls = 0;
    const { body, state } = makeSource({
      chunks: [encode('{"a"'), encode(':1}')],
    });
    const read = beginNarrativeResponseFrame(
      body,
      1024,
      new AbortController().signal,
      () => {
        calls += 1;
        if (calls === 2) throw failure;
      },
    );
    await expect(read.result).rejects.toBe(failure);
    await expect(read.settled).resolves.toBe('settled');
    expect(state.pulls).toBe(1);
    expect(state.cancels).toBe(1);
    expect(body.locked).toBe(false);
  });

  it.each([
    ['at complete end', 3],
    ['after final decode', 4],
  ])(
    'a checkpoint throwing %s rejects, publishes nothing and does not cancel',
    async (_name, throwAt) => {
      const failure = new Error('owner-changed');
      let calls = 0;
      const { body, state } = makeSource({ chunks: [encode('{"a":1}')] });
      const read = beginNarrativeResponseFrame(
        body,
        1024,
        new AbortController().signal,
        () => {
          calls += 1;
          if (calls === throwAt) throw failure;
        },
      );
      await expect(read.result).rejects.toBe(failure);
      await expect(read.settled).resolves.toBe('settled');
      expect(calls).toBe(throwAt);
      expect(state.cancels).toBe(0);
      expect(body.locked).toBe(false);
    },
  );
});
