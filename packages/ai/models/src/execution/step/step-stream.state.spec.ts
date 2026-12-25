import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import type { TextStreamPart, ToolSet } from 'ai';
import { StepStreamState } from './step-stream.state.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

function reader(
  parts: readonly TextStreamPart<ToolSet>[],
  { failWith, cancel }: { failWith?: Error; cancel?: () => Promise<void> } = {},
) {
  let at = 0;
  const log = { cancels: 0 };
  const source = new ReadableStream<TextStreamPart<ToolSet>>(
    {
      pull(controller) {
        const value = parts[at++];
        if (value !== undefined) {
          controller.enqueue(value);
        } else if (failWith) {
          controller.error(failWith);
        } else {
          controller.close();
        }
      },
      cancel() {
        log.cancels += 1;
        return cancel?.();
      },
    },
    { highWaterMark: 0 },
  );
  return { stream: source.getReader(), log };
}
function guard(source?: Promise<void>) {
  const stops: unknown[] = [];
  return {
    stops,
    stop: (reason?: string) => void stops.push(reason),
    sourceCancellation: () => source,
  };
}
const signal = () => new AbortController().signal;
const delta = (text: string): TextStreamPart<ToolSet> => ({
  type: 'text-delta',
  id: '1',
  text,
});

test('MOD-32 MOD-86: text and tool-input deltas are offered in order with their UTF-8 size, and reasoning never is', async () => {
  const offered: unknown[] = [];
  const { stream } = reader([
    { type: 'reasoning-delta', id: 'r', text: 'secret' },
    delta('é'),
    { type: 'tool-input-delta', id: 't', delta: '{' },
    delta('b'),
  ]);
  const error = await new StepStreamState(stream, guard()).readAll(signal(), {
    offer: (text, bytes) => void offered.push([text, bytes]),
  });
  assert.equal(error, undefined);
  assert.deepEqual(offered, [
    ['é', 2],
    ['{', 1],
    ['b', 1],
  ]);
});

test('MOD-18: the first error is answered, whether a part states it or the read throws', async () => {
  const first = new Error('first');
  const second = new Error('second');
  const parts: TextStreamPart<ToolSet>[] = [
    { type: 'error', error: first },
    { type: 'error', error: second },
  ];
  for (const [given, expected] of [
    [reader(parts, { failWith: second }), first],
    [reader([], { failWith: second }), second],
  ] as const) {
    const stream = new StepStreamState(given.stream, guard());
    assert.equal(await stream.readAll(signal(), undefined), expected);
  }
});

test('MOD-16: an abort before or during the read stops the guard and cancels the reader once', async () => {
  for (const early of [true, false]) {
    const controller = new AbortController();
    if (early) {
      controller.abort();
    }
    const { stream, log } = reader([delta('a'), delta('b')]);
    const stopper = guard();
    await new StepStreamState(stream, stopper).readAll(controller.signal, {
      offer: () => {
        controller.abort();
      },
    });
    assert.deepEqual(stopper.stops, ['stopped']);
    assert.equal(log.cancels, 1);
  }
});

test('MOD-16: an abort after the read has ended stops nothing', async () => {
  const controller = new AbortController();
  const { stream, log } = reader([]);
  const stopper = guard();
  await new StepStreamState(stream, stopper).readAll(
    controller.signal,
    undefined,
  );
  controller.abort();
  assert.deepEqual([stopper.stops, log.cancels], [[], 0]);
});

test('MOD-30: cleanup is confirmed with nothing to cancel, or once the source acknowledges', async () => {
  for (const source of [undefined, Promise.resolve()]) {
    const stream = new StepStreamState(reader([]).stream, guard(source));
    assert.equal(await stream.confirmCancellation(2_000), 'confirmed');
  }
  const aborted = new StepStreamState(
    reader([delta('a')], {
      cancel: () => Promise.reject(new Error('errored')),
    }).stream,
    guard(),
  );
  await aborted.readAll(AbortSignal.abort(), undefined);
  assert.equal(await aborted.confirmCancellation(2_000), 'confirmed');
});

test('MOD-30 MOD-80: a rejected source cancellation is unconfirmed', async () => {
  const source = Promise.reject(new Error('no'));
  source.catch(() => undefined);
  const stream = new StepStreamState(reader([]).stream, guard(source));
  assert.equal(await stream.confirmCancellation(2_000), 'unconfirmed');
});

test('MOD-30 MOD-80: a cancellation not acknowledged is unconfirmed exactly at the cleanup bound', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const never = new Promise<void>(() => undefined);
  const stream = new StepStreamState(reader([]).stream, guard(never));
  const seen: string[] = [];
  stream.confirmCancellation(2_000).then(
    (value) => seen.push(value),
    () => undefined,
  );
  await tick();
  vi.advanceTimersByTime(1_999);
  await tick();
  assert.deepEqual(seen, []);
  vi.advanceTimersByTime(1);
  await tick();
  assert.deepEqual(seen, ['unconfirmed']);
});
