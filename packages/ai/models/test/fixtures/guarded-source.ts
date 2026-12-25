// The stream guard over a source that hands out one part at a time, and the parts it is given.
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { MockLanguageModelV4 } from 'ai/test';
import { StreamGuardState } from '../../src/execution/step/stream-guard.state.js';
import type { StreamGuardCaps } from '../../src/execution/step/stream-guard.types.js';

export type Part = LanguageModelV4StreamPart;

export const CAPS: StreamGuardCaps = {
  events: 10,
  textUnits: 5,
  metadataBytes: 1000,
  rawBytes: 1000,
};
export const START: Part = { type: 'text-start', id: '1' };
export const END: Part = { type: 'text-end', id: '1' };
const FINISH: Part = {
  type: 'finish',
  usage: {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  },
  finishReason: { unified: 'stop', raw: 'stop' },
};
export const SOURCE: Part = {
  type: 'source',
  sourceType: 'url',
  id: 's',
  url: 'https://x.invalid',
};
export const FILE = { type: 'data', data: 'AA==' } as const;
/** 39 bytes of JSON. */
export const METADATA: Part = { type: 'response-metadata', id: 'abc' };
/** 136 bytes of JSON together. */
export const REASONING: Part[] = [
  { type: 'reasoning-start', id: 'r' },
  { type: 'reasoning-delta', id: 'r', delta: 'thinking hard about it' },
  { type: 'reasoning-end', id: 'r' },
];
/** 210 bytes of JSON together. */
export const TOOL_CALL: Part[] = [
  { type: 'tool-input-start', id: 't', toolName: 'n' },
  { type: 'tool-input-delta', id: 't', delta: '{"a"' },
  { type: 'tool-input-end', id: 't' },
  { type: 'tool-call', toolCallId: 't', toolName: 'n', input: '{"a":1}' },
];
/** What JSON cannot hold, where the SDK's types allow only JSON. */
export const UNMEASURABLE = Object.assign({ x: '' }, { x: 1n });

export function makeDelta(delta: string): Part {
  return { type: 'text-delta', id: '1', delta };
}

/** A whole stream of one text: 5 events with one delta. */
export function makeText(...deltas: string[]): Part[] {
  const start: Part = { type: 'stream-start', warnings: [] };
  return [start, START, ...deltas.map(makeDelta), END, FINISH];
}

interface Given {
  readonly caps?: Partial<StreamGuardCaps>;
  readonly parts?: readonly Part[];
  readonly headers?: Record<string, string>;
  readonly onPart?: (part: Part) => void;
  /** How the source ends its cancellation. */
  readonly acknowledge?: () => Promise<void>;
  /** What the call for the stream waits for. */
  readonly opening?: Promise<void>;
}

/** The guard over a source that hands out `parts` one read at a time and counts what is done to it. */
export function guardedSource(given: Given = {}) {
  const { parts = makeText('a'), headers, acknowledge, opening } = given;
  const source = { opens: 0, pulls: 0, cancels: Array<unknown>() };
  const waiting = [...parts];
  const stream = new ReadableStream<Part>(
    {
      pull(controller) {
        source.pulls += 1;
        const part = waiting.shift();
        if (part === undefined) {
          controller.close();
        } else {
          controller.enqueue(part);
        }
      },
      cancel(reason) {
        source.cancels.push(reason);
        return acknowledge?.();
      },
    },
    { highWaterMark: 0 },
  );
  const streamGuardState = new StreamGuardState(
    { ...CAPS, ...given.caps },
    given.onPart,
  );
  const open = async () => {
    const opened = await streamGuardState.middleware.wrapStream?.({
      doStream: async () => {
        source.opens += 1;
        await opening;
        return { stream, ...(headers && { response: { headers } }) };
      },
      doGenerate: () => Promise.reject(new Error('unused')),
      params: { prompt: [] },
      model: new MockLanguageModelV4(),
    });
    if (opened === undefined) {
      throw new Error('the guard wraps no stream');
    }
    return opened;
  };
  /** The parts that the SDK is given, and the failure that ends them. */
  const readAll = async () => {
    const seen: Part[] = [];
    try {
      const reader = (await open()).stream.getReader();
      for (;;) {
        const next = await reader.read();
        if (next.done) {
          return { seen, error: undefined };
        }
        seen.push(next.value);
      }
    } catch (error) {
      return { seen, error };
    }
  };
  return { streamGuardState, source, open, readAll };
}
