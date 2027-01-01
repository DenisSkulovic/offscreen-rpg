// What the cases of the step invocation service give it: replies of the synthetic provider, streams that the real
// adapter cannot be made to give, a caller's ports, and time that passes only when told to.
import { Output } from 'ai';
import type { TextStreamPart, ToolSet } from 'ai';
import { vi } from 'vitest';
import { z } from 'zod';
import type {
  ProviderModelClient,
  StepStreamReader,
  StreamHooks,
} from '../../src/execution/step/provider-model.client.js';
import type {
  InvokeContext,
  StepRequest,
  StepTimeout,
} from '../../src/execution/step/step.types.js';
import {
  call,
  chunk,
  completion,
  GENERATION_ID,
  must,
  sse,
  USAGE,
} from './provider.js';
import { stalledStream, stepRequest } from './step.js';

/** What one scripted stream is given to act on. */
export interface Played {
  readonly hooks: StreamHooks;
  /** The step's own stop signal. */
  readonly stop: AbortSignal;
}
interface InputFrame {
  readonly index?: number;
  readonly name?: string;
  readonly finish?: string;
}
export type Play = (given: Played) => StepStreamReader;

export const AT = new Date('2026-12-25T10:00:00.000Z');
export const CLEANUP_MS = 300;
/** How long a step of `makeContext` may take. */
export const STEP_MS = 10_000;

export const LABELLED = Output.object({
  schema: z.strictObject({ label: z.string() }),
});
/** An output whose parsing never ends, so the native call never does. */
export const UNPARSED = {
  ...Output.text(),
  parseCompleteOutput: async () => await new Promise<never>(() => undefined),
};

/** What the evidence says of every reply of `completion`. */
export const STATED = {
  effectIds: [GENERATION_ID],
  usage: { input: 4, output: 3 },
  cost: '0.000123',
};

export const CANCELLED = { kind: 'cancelled', code: 'caller_abort' };
export const LATE = { kind: 'failed', code: 'deadline_exhausted' };
export const UNTOLD = { kind: 'unknown', code: 'quantity_invalid' };
export const UNSENT = { possiblySent: false, cleanup: 'confirmed' };
/** What the evidence says of the step that `given.complete` reports. */
export const COMPLETED = {
  effectIds: [],
  usage: { input: 4, output: 1 },
  cost: '0.5',
  finishReason: 'stop',
};
/** Caps that hold for `padded`. */
export const FITS = {
  events: 64,
  textUnits: 5,
  metadataBytes: 4096,
  rawBytes: 8192,
};

/** The time the services under test read. */
export function clock(): Date {
  return new Date();
}

export function makeContext(over: Partial<InvokeContext> = {}): InvokeContext {
  return {
    deadlineAt: AT.getTime() + STEP_MS,
    consume: () => true,
    ...over,
  };
}

/** A permit port that answers `answer` and keeps what it was asked. */
export function makePermit(answer = true): {
  readonly asked: Uint8Array[];
  readonly consume: (bytes: Uint8Array) => boolean;
} {
  const asked: Uint8Array[] = [];
  return {
    asked,
    consume: (bytes) => {
      asked.push(bytes);
      return answer;
    },
  };
}

/** Lets the stream work already queued run; no clock. */
export async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
}

/** Stops the clock and every timer at `AT`. */
export function stopTime(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: AT });
}

/** Lets `ms` pass on the stopped clock, with the work before and after it. */
export async function pass(ms: number): Promise<void> {
  await settle();
  vi.advanceTimersByTime(ms);
  await settle();
}

export async function toolCalls(
  ...calls: readonly ReturnType<typeof call>[]
): Promise<Response> {
  return await completion(null, {
    finish: 'tool_calls',
    message: { tool_calls: calls },
  });
}

export async function readCall(): Promise<Response> {
  return await toolCalls(call('c1', 'read_record', '{"id":"a"}'));
}

export function failedWith(status: number, metadata?: object): Response {
  const error = { code: status, message: 'x', metadata };
  return new Response(JSON.stringify({ error }), { status });
}

/** The frames, and then the end of the connection without the closing mark. */
export async function cutOff(...frames: Parameters<typeof sse>[0]) {
  const body = await sse(frames).text();
  return new Response(body.replace('data: [DONE]\n\n', ''), {
    headers: { 'content-type': 'text/event-stream' },
  });
}

/** An answer behind a comment, which adds raw bytes and nothing else, so that the raw cap can trip on its own. */
export async function padded(): Promise<Response> {
  const body = await (await completion('hello')).text();
  return new Response(`: ${'x'.repeat(5000)}\n\n${body}`, {
    headers: { 'content-type': 'text/event-stream' },
  });
}

/** An answer that cites a page, which the package does not know. */
export function cited(): Response {
  const citation = {
    url: 'https://example.invalid',
    title: 't',
    start_index: 0,
    end_index: 1,
  };
  return sse([
    chunk({
      role: 'assistant',
      content: 'see',
      annotations: [{ type: 'url_citation', url_citation: citation }],
    }),
    chunk({}, 'stop', { usage: USAGE }),
  ]);
}

export function reasoned(): Response {
  return sse([
    chunk({
      role: 'assistant',
      reasoning: 'secret',
      reasoning_details: [{ type: 'reasoning.text', text: 'secret' }],
    }),
    chunk({ content: 'hel' }),
    chunk({ content: 'lo' }, 'stop', { usage: USAGE }),
  ]);
}

/** One frame of a call's input; the first also names the call. */
export function inputChunk(
  args: string,
  { index = 0, name, finish }: InputFrame = {},
): ReturnType<typeof chunk> {
  const named = name !== undefined && {
    id: `call-${String(index)}`,
    type: 'function',
  };
  return chunk(
    {
      tool_calls: [
        {
          index,
          ...named,
          function: { ...(name !== undefined && { name }), arguments: args },
        },
      ],
    },
    finish,
    finish === undefined ? {} : { usage: USAGE },
  );
}

/** A provider client whose one stream is `play`; it asks the permit first unless told otherwise. */
export function scriptedClient(
  play: Play,
  { asks = true }: { readonly asks?: boolean } = {},
): Pick<ProviderModelClient, 'openStream' | 'captureWire'> & {
  readonly opened: (StepTimeout | undefined)[];
} {
  const opened: (StepTimeout | undefined)[] = [];
  return {
    opened,
    openStream: (request, ports, _guard, hooks) => {
      opened.push(hooks.timeout);
      if (asks) {
        ports.consume(new Uint8Array(1));
      }
      return play({ hooks, stop: request.abortSignal });
    },
    captureWire: async () =>
      await Promise.reject(new Error('no wire was to be captured')),
  };
}

/** A stream that answers each read with the next part, or closes. */
export function makeReader(
  next: () => Promise<TextStreamPart<ToolSet> | undefined>,
): StepStreamReader {
  return new ReadableStream<TextStreamPart<ToolSet>>(
    {
      async pull(controller) {
        const part = await next();
        if (part === undefined) {
          controller.close();
        } else {
          controller.enqueue(part);
        }
      },
    },
    { highWaterMark: 0 },
  ).getReader();
}

/** Reports the SDK's completed step of a plain answer to the stream's hook. */
export function complete(hooks: StreamHooks): void {
  Reflect.apply(must(hooks.onStepEnd, 'the step hook'), undefined, [
    {
      finishReason: 'stop',
      rawFinishReason: 'stop',
      text: 'whole',
      toolCalls: [],
      content: [{ type: 'text', text: 'whole' }],
      response: { messages: [{ role: 'assistant', content: 'whole' }] },
      usage: {
        totalTokens: 5,
        raw: { prompt_tokens: 4, completion_tokens: 1 },
      },
      providerMetadata: { openrouter: { usage: { cost: 0.5 } } },
    },
  ]);
}

/** A stream that completes the step and ends. */
export function answered({ hooks }: Played): StepStreamReader {
  complete(hooks);
  return makeReader(() => Promise.resolve(undefined));
}

/** A stream that completes the step only once it is told to stop. */
export function answeredOnStop({ hooks, stop }: Played): StepStreamReader {
  return makeReader(
    async () =>
      await new Promise((resolve) => {
        stop.addEventListener(
          'abort',
          () => {
            complete(hooks);
            resolve(undefined);
          },
          { once: true },
        );
      }),
  );
}

/** A stream of text deltas that lets the preview's publisher take the first before the rest arrive. */
export function spoken(texts: readonly string[]): Play {
  return ({ hooks }) => {
    const rest = texts.values();
    let read = 0;
    return makeReader(async () => {
      read += 1;
      if (read === 2) {
        await new Promise((resolve) => {
          setImmediate(resolve);
        });
      }
      const text = rest.next().value;
      if (text !== undefined) {
        return { type: 'text-delta', id: '1', text };
      }
      complete(hooks);
      return undefined;
    });
  };
}

/** A publisher that holds each piece until `release`, which lets it take all that still wait. */
export function makeSlowPublisher(): {
  readonly published: string[];
  readonly preview: (text: string) => Promise<void>;
  readonly release: () => Promise<void>;
} {
  const published: string[] = [];
  const state = { free: (): void => undefined };
  return {
    published,
    preview: async (text) => {
      published.push(text);
      await new Promise<void>((resolve) => {
        state.free = resolve;
      });
    },
    release: async () => {
      let before = -1;
      while (published.length !== before) {
        before = published.length;
        state.free();
        await new Promise((resolve) => {
          setImmediate(resolve);
        });
      }
    },
  };
}

export async function twoCalls(): Promise<Response> {
  return await toolCalls(
    call('c1', 'read_record', '{"id":"a"}'),
    call('c2', 'write_note', '{"text":"b"}'),
  );
}

/** A stream that fails once it has completed the step. */
export function brokenAfterReply({ hooks }: Played): StepStreamReader {
  complete(hooks);
  return makeReader(
    async () => await Promise.reject(new Error('connection lost')),
  );
}

/** A reply that comes when the case lets it arrive. */
export function makeLateReply(): {
  readonly reply: () => Promise<Response>;
  readonly arrive: (response: Response) => void;
} {
  const state = { arrive: (_response: Response): void => undefined };
  const arrival = new Promise<Response>((resolve) => {
    state.arrive = resolve;
  });
  return {
    reply: async () => await arrival,
    arrive: (response) => {
      state.arrive(response);
    },
  };
}

/** A step's request, and its caller's abort. */
export function abortable(): {
  readonly abort: () => void;
  readonly request: StepRequest;
} {
  const caller = new AbortController();
  const abort = () => {
    caller.abort();
  };
  return { abort, request: stepRequest({ abortSignal: caller.signal }) };
}

/** Lets a step run for `ms`: whether it had ended a millisecond earlier, and how it ended. */
export async function endAfter<T>(
  pending: Promise<T>,
  ms: number,
): Promise<{ readonly early: boolean; readonly outcome: T }> {
  const state = { ended: false };
  const watched = pending.finally(() => {
    state.ended = true;
  });
  await pass(ms - 1);
  const early = state.ended;
  await pass(1);
  return { early, outcome: await watched };
}

/** Silences the console, and answers what it was given since. */
export function muteConsole(): () => unknown[] {
  const levels = ['log', 'info', 'warn', 'error', 'debug'] as const;
  const spies = levels.map((level) =>
    vi.spyOn(console, level).mockImplementation(() => undefined),
  );
  return () => spies.flatMap((spy) => spy.mock.calls);
}

/** Ports that write down, in order, each effect id and each piece of preview they are given. */
export function makeEvents(): {
  readonly events: string[];
  readonly ports: Pick<InvokeContext, 'onEffectId' | 'preview'>;
} {
  const events: string[] = [];
  return {
    events,
    ports: {
      onEffectId: (id) => void events.push(`id:${id}`),
      preview: (text) => Promise.resolve(events.push(`text:${text}`)),
    },
  };
}

/** A reply that names `id` in its header, stops after one frame and never acknowledges a cancel. */
export function stalledWithId(id: string, onRead: () => void): Response {
  const { body } = stalledStream({ cancel: 'never', onRead });
  return new Response(body, {
    headers: { 'content-type': 'text/event-stream', 'x-generation-id': id },
  });
}
