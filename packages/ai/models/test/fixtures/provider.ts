// A synthetic OpenRouter installed as the global `fetch`, so the specification tests run the real live transport and
// the real AI SDK adapter without any network. A request the fixture does not recognize fails the test run.
import { streamedCompletion } from './sse.js';
import type { Json } from './sse.js';

/** The value, or a failure naming what was missing. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) {
    throw new Error(`expected ${what} to be present`);
  }
  return value;
}

export const BASE = 'https://openrouter.invalid/api/v1';
export const CHAT = `${BASE}/chat/completions`;
export const MODEL = 'openai/gpt-4o-mini';
export const KEY = 'fixture-key-not-a-secret';
export const ROUTING = {
  only: ['openai'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
} as const;
export const CAPS = {
  events: 8192,
  textUnits: 16_384,
  metadataBytes: 512 * 1024,
  rawBytes: 2 * 1024 * 1024,
};
export const BOUNDS = {
  baseURL: BASE,
  endpointPath: '/chat/completions' as const,
  maxRequestBytes: 64 * 1024,
  maxResponseBytes: 1024 * 1024,
  effectIdHeaders: ['x-generation-id'],
};
export const GENERATION_ID = 'gen-fixture-1';

export interface Exchange {
  readonly method: string;
  readonly url: string;
  readonly headers: Headers;
  readonly body: Uint8Array;
}
type Handler = (exchange: Exchange) => Response | Promise<Response>;

/** Every request the fixture saw, in order. */
export const exchanges: Exchange[] = [];
export function posts(): Exchange[] {
  return exchanges.filter((e) => e.method === 'POST');
}
export function reads(): Exchange[] {
  return exchanges.filter((e) => e.method === 'GET');
}

const handlers: { chat: Handler; generation: Handler } = {
  chat: async () => await completion('hello'),
  generation: () => record(),
};

/** Sets how the next exchanges are answered and forgets earlier ones. */
export function answer(
  onChat: Handler,
  onGeneration: Handler = () => record(),
): void {
  exchanges.length = 0;
  handlers.chat = onChat;
  handlers.generation = onGeneration;
}

globalThis.fetch = async (
  input: string | URL | Request,
  init?: RequestInit,
) => {
  const request = new Request(input, init);
  if (request.signal.aborted) {
    throw request.signal.reason;
  }
  const exchange: Exchange = {
    method: request.method,
    url: request.url,
    headers: request.headers,
    body: new Uint8Array(await request.arrayBuffer()),
  };
  exchanges.push(exchange);
  if (request.method === 'POST' && request.url === CHAT) {
    return await handlers.chat(exchange);
  }
  if (
    request.method === 'GET' &&
    request.url.startsWith(`${BASE}/generation?`)
  ) {
    return await handlers.generation(exchange);
  }
  throw new Error(`UNEXPECTED_NETWORK ${request.method} ${request.url}`);
};

export const USAGE = {
  prompt_tokens: 4,
  completion_tokens: 3,
  total_tokens: 7,
  cost: 0.000123,
};

/** A chat completion, streamed as the SSE the invoker requests. */
export function completion(
  content: string | null,
  options: {
    finish?: string;
    message?: Json;
    usage?: Json | null;
    headers?: Record<string, string>;
  } = {},
): Promise<Response> {
  const {
    finish = 'stop',
    message = {},
    usage = USAGE,
    headers = {},
  } = options;
  return streamedCompletion(
    new Response(
      JSON.stringify({
        id: GENERATION_ID,
        object: 'chat.completion',
        created: 1_711_115_037,
        model: MODEL,
        provider: 'OpenAI',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content, ...message },
            finish_reason: finish,
          },
        ],
        ...(usage === null ? {} : { usage }),
      }),
      {
        status: 200,
        headers: { 'content-type': 'application/json', ...headers },
      },
    ),
  );
}

export function call(id: string, name: string, args: string): Json {
  return { id, type: 'function', function: { name, arguments: args } };
}

/** One frame of a streamed reply. */
export function chunk(
  delta: Json,
  finish: string | null = null,
  over: Json = {},
): Json {
  return {
    id: GENERATION_ID,
    model: MODEL,
    choices: [{ index: 0, delta, finish_reason: finish }],
    ...over,
  };
}

/** A raw SSE body from the given data frames. */
export function sse(frames: readonly (Json | string)[]): Response {
  return new Response(
    frames
      .map((f) => `data: ${typeof f === 'string' ? f : JSON.stringify(f)}\n\n`)
      .join('') + 'data: [DONE]\n\n',
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );
}

/**
 * The provider's generation record. `cost` is written into the JSON text as given, so a test can check that the
 * exact supplier text survives.
 */
export function record(
  over: Json = {},
  cost: string | null = '0.000123',
): Response {
  const data = {
    id: GENERATION_ID,
    model: MODEL,
    provider_name: 'OpenAI',
    is_byok: false,
    cancelled: false,
    finish_reason: 'stop',
    native_tokens_prompt: 4,
    native_tokens_completion: 3,
    ...over,
  };
  const json = JSON.stringify({ data });
  const text =
    cost === null ? json : json.replace(/}}$/, `,"total_cost":${cost}}}`);
  return new Response(text, {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}
