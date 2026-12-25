// The variants that the cases of the step invocation service run over: what is given, and what each must end as.
import { readFileSync } from 'node:fs';
import type { OutputInterface } from 'ai';
import { vi } from 'vitest';
import type { StepObservation } from '../../src/execution/step/step-result.types.js';
import type {
  InvokeContext,
  StepRequest,
} from '../../src/execution/step/step.types.js';
import {
  AT,
  CANCELLED,
  cited,
  cutOff,
  failedWith,
  inputChunk,
  LABELLED,
  readCall,
  STEP_MS,
  toolCalls,
  twoCalls,
  UNTOLD,
} from './invocation.js';
import { call, chunk, completion, sse } from './provider.js';
import { finalRequest, stepRequest } from './step.js';

type Respond = () => Response | Promise<Response>;

/** Replies without a usable token total. */
export const UNTOLD_REPLIES: readonly { given: string; respond: Respond }[] = [
  { given: 'that is HTTP 500', respond: () => failedWith(500) },
  { given: 'cut off', respond: () => cutOff(chunk({ content: 'par' })) },
  {
    given: 'that is an error in the stream',
    respond: () => sse([{ error: { message: 'boom', code: 500 } }]),
  },
  {
    given: 'cut off in the input of a call',
    respond: () => cutOff(inputChunk('{"id":', { name: 'read_record' })),
  },
  {
    given: 'with a whole call and no end',
    respond: () => cutOff(inputChunk('{"id":"a"}', { name: 'read_record' })),
  },
  { given: 'that is no stream', respond: () => new Response('nope') },
  { given: 'with a part of an unknown kind', respond: cited },
];

/** Replies that are accepted: an object, calls, and calls that are the caller's or the tool's to refuse. */
export const ACCEPTED: readonly {
  given: string;
  respond: Respond;
  output?: OutputInterface;
  result: object;
  finishReason: string;
}[] = [
  {
    given: 'the object asked for',
    respond: () => completion('{"label":"ok"}'),
    output: LABELLED,
    result: { kind: 'answer', object: { label: 'ok' } },
    finishReason: 'stop',
  },
  {
    given: 'two calls',
    respond: twoCalls,
    result: {
      kind: 'proposals',
      calls: [
        { toolCallId: 'c1', toolName: 'read_record', input: { id: 'a' } },
        { toolCallId: 'c2', toolName: 'write_note', input: { text: 'b' } },
      ],
      responseMessages: [
        { content: [{ toolCallId: 'c1' }, { toolCallId: 'c2' }] },
      ],
    },
    finishReason: 'tool-calls',
  },
  { given: 'a tool not offered', ...proposed('nope', { id: 'a' }) },
  { given: 'refused input', ...proposed('read_record', { id: 1 }) },
  {
    given: 'a call with empty input',
    respond: () => toolCalls(call('c1', 'read_record', '')),
    result: {
      kind: 'proposals',
      calls: [{ toolCallId: 'c1', toolName: 'read_record', input: {} }],
    },
    finishReason: 'tool-calls',
  },
];

/** Replies that are not accepted, each with what the step ends as. */
export const REJECTED: readonly {
  given: string;
  respond: Respond;
  request?: StepRequest;
  result: object;
  finishReason: string;
}[] = [
  {
    given: 'cut at its length',
    respond: () => completion('partial', { finish: 'length' }),
    result: { kind: 'failed', code: 'unexpected_finish' },
    finishReason: 'length',
  },
  {
    given: 'stopped by a filter',
    respond: () => completion('partial', { finish: 'content_filter' }),
    result: { kind: 'failed', code: 'unexpected_finish' },
    finishReason: 'content-filter',
  },
  {
    given: 'whose call has broken input',
    respond: () => toolCalls(call('c1', 'read_record', '{"id":')),
    result: { kind: 'failed', code: 'invalid_input' },
    finishReason: 'tool-calls',
  },
  {
    given: 'whose call breaks off in its second frame',
    respond: () =>
      sse([
        inputChunk('{"id"', { name: 'read_record' }),
        inputChunk(':', { finish: 'tool_calls' }),
      ]),
    result: { kind: 'failed', code: 'invalid_input' },
    finishReason: 'tool-calls',
  },
  {
    given: 'that stops amid a call',
    respond: () =>
      completion('done', {
        message: { tool_calls: [call('c1', 'read_record', '{"id":')] },
      }),
    result: { kind: 'failed', code: 'calls_on_stop' },
    finishReason: 'stop',
  },
  {
    given: 'that stops after a call with empty input',
    respond: () =>
      completion('done', {
        message: { tool_calls: [call('c1', 'read_record', '')] },
      }),
    result: { kind: 'failed', code: 'calls_on_stop' },
    finishReason: 'stop',
  },
  {
    given: 'whose call names a prototype',
    respond: () =>
      toolCalls(call('c1', 'read_record', '{"id":"a","__proto__":{}}')),
    result: { kind: 'failed', code: 'invalid_input' },
    finishReason: 'tool-calls',
  },
  {
    given: 'whose call names the prototype of a constructor',
    respond: () =>
      toolCalls(call('c1', 'read_record', '{"constructor":{"prototype":{}}}')),
    result: { kind: 'failed', code: 'invalid_input' },
    finishReason: 'tool-calls',
  },
  {
    given: 'with a whole call that ends in an error',
    respond: () => finishedCall('error'),
    result: { kind: 'failed', code: 'unexpected_finish' },
    finishReason: 'other',
  },
  {
    given: 'with a whole call and an unknown end',
    respond: () => finishedCall('banana'),
    result: { kind: 'failed', code: 'unexpected_finish' },
    finishReason: 'other',
  },
  {
    given: 'without text',
    respond: () => completion(''),
    result: { kind: 'failed', code: 'empty_answer' },
    finishReason: 'stop',
  },
  {
    given: 'whose object does not parse',
    respond: () => completion('{"label":7}'),
    request: finalRequest({ output: LABELLED }),
    result: { kind: 'failed', code: 'native_error' },
    finishReason: 'stop',
  },
  {
    given: 'with nonempty reasoning details',
    respond: () =>
      completion(null, {
        finish: 'tool_calls',
        message: {
          reasoning_details: [
            { type: 'reasoning.text', text: 'thinking', format: 'unknown' },
          ],
          tool_calls: [call('c1', 'read_record', '{"id":"a"}')],
        },
      }),
    result: { kind: 'failed', code: 'unsupported_continuation_state' },
    finishReason: 'tool-calls',
  },
  {
    given: 'that stops and calls',
    respond: () =>
      completion(null, {
        finish: 'stop',
        message: { tool_calls: [call('c1', 'read_record', '{"id":"a"}')] },
      }),
    result: { kind: 'failed', code: 'calls_on_stop' },
    finishReason: 'stop',
  },
  {
    given: 'with a call where no tools were offered',
    respond: readCall,
    request: finalRequest(),
    result: { kind: 'refused', code: 'final_only_proposal' },
    finishReason: 'tool-calls',
  },
];

/** Steps that must not start: the second exactly at its deadline. */
export const STOPPED = [
  {
    step: 'aborted',
    request: stepRequest({ abortSignal: AbortSignal.abort() }),
    deadlineAt: AT.getTime() + STEP_MS,
    result: CANCELLED,
  },
  {
    step: 'late',
    request: stepRequest(),
    deadlineAt: AT.getTime(),
    result: { kind: 'refused', code: 'deadline_exhausted' },
  },
];

/** What a permit port may answer beside `true`. */
export const REFUSALS = [
  { permit: false },
  { permit: 1 },
  { permit: 'true' },
  { permit: Promise.resolve(true) },
];

/** Usage blocks of complete replies, and the counts to state for each. */
export const USAGES = [
  { usage: null, counts: {} },
  {
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    counts: { input: 0, output: 0 },
  },
];

/** Ports of a caller that fail the step they are given to. */
export const FAILING_PORTS: readonly {
  port: string;
  ports: Partial<InvokeContext>;
}[] = [
  { port: 'effect-id port that never settles', ports: { onEffectId: stall } },
  {
    port: 'effect-id port that throws',
    ports: {
      onEffectId: () => {
        throw new Error('x');
      },
    },
  },
  { port: 'preview that never settles', ports: { preview: stall } },
  {
    port: 'preview that fails',
    ports: { preview: () => Promise.reject(new Error('broker down')) },
  },
  {
    port: 'preview that refuses',
    ports: { preview: () => Promise.resolve(false) },
  },
];

/** What waits for a slow publisher, for how long, and how many pieces it takes in all. */
export const WAITING = [
  { waiting: '1024 pieces', texts: many(1025), afterMs: 0, taken: 1025 },
  { waiting: '1025 pieces', texts: many(1026), afterMs: 0, taken: 1 },
  { waiting: '256 KiB', texts: aroundText(262_143), afterMs: 0, taken: 3 },
  { waiting: 'a byte more', texts: aroundText(262_144), afterMs: 0, taken: 1 },
  { waiting: 'one for 999 ms', texts: many(2), afterMs: 999, taken: 2 },
  { waiting: 'one for a second', texts: many(2), afterMs: 1000, taken: 1 },
];

/** How a native call can end without asking the permit. */
export const UNASKED: readonly {
  ended: string;
  end: (abort: () => void) => void;
  result: StepObservation;
}[] = [
  {
    ended: 'in time',
    end: () => undefined,
    result: { kind: 'refused', code: 'not_sent' },
  },
  {
    ended: 'late',
    end: () => {
      vi.advanceTimersByTime(STEP_MS);
    },
    result: { kind: 'refused', code: 'deadline_exhausted' },
  },
  {
    ended: 'aborted',
    end: (abort) => {
      abort();
    },
    result: { kind: 'cancelled', code: 'caller_abort' },
  },
];

/** Changes to caps that just hold, and what the step then ends as. */
export const CAPPED = [
  { cap: {}, result: { kind: 'answer' } },
  { cap: { events: 3 }, result: UNTOLD },
  { cap: { textUnits: 4 }, result: UNTOLD },
  { cap: { metadataBytes: 64 }, result: UNTOLD },
  { cap: { rawBytes: 4096 }, result: UNTOLD },
];

/** Every source file that `file` reaches through its imports, with its text. */
export function readModuleGraph(
  file: URL,
  seen = new Map<string, string>(),
): ReadonlyMap<string, string> {
  if (!seen.has(file.href)) {
    const source = readFileSync(file, 'utf8');
    seen.set(file.href, source);
    for (const [, next] of source.matchAll(
      /from '(\.{1,2}\/[\w./-]+)\.js'/gu,
    )) {
      readModuleGraph(new URL(`${String(next)}.ts`, file), seen);
    }
  }
  return seen;
}

async function finishedCall(finish: string): Promise<Response> {
  return await completion(null, {
    finish,
    message: { tool_calls: [call('c1', 'read_record', '{"id":"a"}')] },
  });
}

function proposed(toolName: string, input: object) {
  return {
    respond: () => toolCalls(call('c1', toolName, JSON.stringify(input))),
    result: {
      kind: 'proposals',
      calls: [{ toolCallId: 'c1', toolName, input }],
      responseMessages: [{ role: 'assistant' }],
    },
    finishReason: 'tool-calls',
  };
}

function many(count: number): string[] {
  return Array.from({ length: count }, () => 'a');
}

function aroundText(length: number): string[] {
  return ['a', 'x'.repeat(length), 'y'];
}

async function stall(): Promise<void> {
  await new Promise(() => undefined);
}
