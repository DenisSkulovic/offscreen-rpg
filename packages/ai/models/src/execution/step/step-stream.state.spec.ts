import type { TextStreamPart, ToolSet } from 'ai';
import { expect, test, vi } from 'vitest';
import {
  CLEANUP_MS,
  inputChunk,
  reasoned,
} from '../../../test/fixtures/invocation.js';
import { answer, CAPS, chunk, sse } from '../../../test/fixtures/provider.js';
import { providerClient, stepRequest } from '../../../test/fixtures/step.js';
import type { StepStreamReader } from './provider-model.client.js';
import { StepStreamState } from './step-stream.state.js';
import { StreamGuardState } from './stream-guard.state.js';

type Part = TextStreamPart<ToolSet>;
interface Given {
  /** What the source answers a cancel with. */
  readonly cancel?: () => Promise<void>;
  /** What the read fails with after its parts. */
  readonly failure?: Error;
  /** The acknowledgement of the guard's own cancel, when it made one. */
  readonly source?: Promise<void>;
}

const FIRST = new Error('first');
const SECOND = new Error('second');
const OPEN: Part = { type: 'tool-input-start', id: 'a', toolName: 'read' };

/** The state over a stream of `parts`, whose guard and source keep how they were stopped. */
function setup(parts: readonly Part[], given: Given = {}) {
  const stops: unknown[] = [];
  const cancels: string[] = [];
  const rest = parts.values();
  const reader: StepStreamReader = new ReadableStream<Part>(
    {
      pull(controller) {
        const { done, value } = rest.next();
        if (done !== true) {
          controller.enqueue(value);
        } else if (given.failure) {
          controller.error(given.failure);
        } else {
          controller.close();
        }
      },
      cancel() {
        cancels.push('reader');
        return given.cancel?.();
      },
    },
    { highWaterMark: 0 },
  ).getReader();
  const stepStreamState = new StepStreamState(reader, {
    stop: (reason) => void stops.push(reason),
    sourceCancellation: () => given.source,
  });
  return { stepStreamState, stops, cancels };
}

function makeDelta(text: string): Part {
  return { type: 'text-delta', id: '1', text };
}

/** What the preview is offered of `reader`, and the read's error. */
async function read(stepStreamState: StepStreamState) {
  const offered: [string, number][] = [];
  const error = await stepStreamState.readAll(new AbortController().signal, {
    offer: (text, bytes) => void offered.push([text, bytes]),
  });
  return { error, offered, texts: offered.map(([text]) => text) };
}

/** The same over the real adapter, whose provider answers with `reply`. */
async function readReply(reply: Parameters<typeof answer>[0]) {
  answer(reply);
  const guard = new StreamGuardState(CAPS);
  const ports = { consume: () => true, onEffectId: () => undefined };
  const reader = providerClient().openStream(stepRequest(), ports, guard, {
    onError: () => undefined,
  });
  return await read(new StepStreamState(reader, guard));
}

test('MOD-32 MOD-86 text and tool inputs are offered in order with their size in UTF-8, and reasoning never is', async () => {
  const { stepStreamState } = setup([
    { type: 'reasoning-delta', id: 'r', text: 'secret' },
    makeDelta('é'),
    { type: 'tool-input-delta', id: 't', delta: '{' },
    makeDelta('b'),
  ]);

  const { error, offered } = await read(stepStreamState);

  expect(error).toBe(undefined);
  expect(offered).toStrictEqual([
    ['é', 2],
    ['{', 1],
    ['b', 1],
  ]);
});

test('MOD-32 MOD-86 the text of a streamed reply is offered as it arrives, without its reasoning', async () => {
  const { texts } = await readReply(reasoned);

  expect(texts).toStrictEqual(['hel', 'lo']);
});

test('MOD-32 MOD-82 the input of a streamed call is offered as it arrives, between two marks on their own lines', async () => {
  const { texts } = await readReply(() =>
    sse([
      chunk({ role: 'assistant', content: 'Here.' }),
      inputChunk('{"text":', { name: 'submit' }),
      inputChunk('"Bells."}', { finish: 'tool_calls' }),
    ]),
  );

  expect(texts).toStrictEqual([
    'Here.',
    '\n[tool submit]\n',
    '{"text":',
    '"Bells."}',
    '\n[/tool]\n',
  ]);
});

test('MOD-32 MOD-82 inputs that are written at the same time are offered as they arrive, inside their marks', async () => {
  const { stepStreamState } = setup([
    OPEN,
    { type: 'tool-input-start', id: 'b', toolName: 'write' },
    { type: 'tool-input-delta', id: 'a', delta: '1' },
    { type: 'tool-input-delta', id: 'b', delta: '2' },
    { type: 'tool-input-delta', id: 'a', delta: '3' },
    { type: 'tool-input-end', id: 'b' },
    { type: 'tool-input-end', id: 'a' },
  ]);

  const { texts } = await read(stepStreamState);

  expect(texts).toStrictEqual([
    '\n[tool read]\n',
    '\n[tool write]\n',
    '1',
    '2',
    '3',
    '\n[/tool]\n',
    '\n[/tool]\n',
  ]);
});

test.each([{ cut: 'ends' }, { cut: 'fails', failure: FIRST }])(
  'MOD-128 an input whose stream $cut before the input does is offered without a closing mark',
  async (given) => {
    const cutInput: Part = { type: 'tool-input-delta', id: 'a', delta: '{' };
    const { stepStreamState } = setup([OPEN, cutInput], given);

    const { texts } = await read(stepStreamState);

    expect(texts).toStrictEqual(['\n[tool read]\n', '{']);
  },
);

test.each<{ of: string; parts: Part[]; error: Error }>([
  {
    of: 'two parts and a read',
    parts: [
      { type: 'error', error: FIRST },
      { type: 'error', error: SECOND },
    ],
    error: FIRST,
  },
  { of: 'a read', parts: [], error: SECOND },
])(
  'MOD-115 MOD-168 the first error of $of is the stream’s',
  async ({ parts, error }) => {
    const { stepStreamState } = setup(parts, { failure: SECOND });

    const seen = await read(stepStreamState);

    expect(seen.error).toBe(error);
  },
);

test.each([
  { when: 'before', caller: AbortSignal.abort() },
  { when: 'during', caller: undefined },
])(
  'MOD-16 MOD-30 an abort $when the read stops the guard and cancels the reader once',
  async ({ caller }) => {
    const controller = new AbortController();
    const parts = [makeDelta('a'), makeDelta('b')];
    const { stepStreamState, stops, cancels } = setup(parts);

    await stepStreamState.readAll(caller ?? controller.signal, {
      offer: () => {
        controller.abort();
      },
    });

    expect(stops).toStrictEqual(['stopped']);
    expect(cancels).toStrictEqual(['reader']);
  },
);

test('MOD-16 an abort after the read has ended stops nothing', async () => {
  const controller = new AbortController();
  const { stepStreamState, stops, cancels } = setup([]);

  await stepStreamState.readAll(controller.signal, undefined);
  controller.abort();

  expect(stops).toStrictEqual([]);
  expect(cancels).toStrictEqual([]);
});

test.each([
  { source: 'without a cancel', given: {}, cleanup: 'confirmed' },
  {
    source: 'that acknowledged its cancel',
    given: { source: Promise.resolve() },
    cleanup: 'confirmed',
  },
])(
  'MOD-18 MOD-80 the cleanup of a source $source is $cleanup',
  async ({ given, cleanup }) => {
    const { stepStreamState } = setup([], given);

    const confirmed = await stepStreamState.confirmCancellation(CLEANUP_MS);

    expect(confirmed).toBe(cleanup);
  },
);

test('MOD-80 a source that refuses its cancel leaves the cleanup unconfirmed', async () => {
  const source = Promise.reject(new Error('no'));
  const { stepStreamState } = setup([], { source });

  const cleanup = await stepStreamState.confirmCancellation(CLEANUP_MS);

  expect(cleanup).toBe('unconfirmed');
});

test('MOD-80 an outer reader that rejects its cancel says nothing of the source', async () => {
  const { stepStreamState } = setup([makeDelta('a')], {
    cancel: () => Promise.reject(new Error('errored')),
  });

  await stepStreamState.readAll(AbortSignal.abort(), undefined);
  const cleanup = await stepStreamState.confirmCancellation(CLEANUP_MS);

  expect(cleanup).toBe('confirmed');
});

test('MOD-30 MOD-80 a cancel that is not acknowledged is unconfirmed at the cleanup bound and not before', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const source = new Promise<void>(() => undefined);
  const { stepStreamState } = setup([], { source });
  const ended = vi.fn<() => void>();

  const pending = stepStreamState
    .confirmCancellation(CLEANUP_MS)
    .finally(ended);
  await vi.advanceTimersByTimeAsync(CLEANUP_MS - 1);
  const endedEarly = ended.mock.calls.length;
  await vi.advanceTimersByTimeAsync(1);

  expect(endedEarly).toBe(0);
  await expect(pending).resolves.toBe('unconfirmed');
});
