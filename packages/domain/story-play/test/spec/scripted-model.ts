// The scripted Storyteller of the Story Play specification harness: a scripted provider behind
// Models' real scripted transport and step invoker, so every model call is a real prepared wire,
// one permit and one send (VERIFICATION.md, Harness). Step N of the script answers the Nth distinct
// request; a request whose exact bytes were seen before is a resend of that request.
import { createHash } from 'node:crypto';
import {
  createStepInvoker,
  createTransport,
  type StepInvoker,
} from '@offscreen/models/execution';
import type {
  ModelRequest,
  ScriptedStep,
  ScriptedStoryteller,
} from './harness.js';

const BASE = 'https://scripted.invalid/api/v1';
const MODEL = 'openai/gpt-4o-mini';
const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

/** The mutable state behind a `ScriptedStoryteller`. */
export interface StorytellerState extends ScriptedStoryteller {
  readonly requests: ModelRequest[];
  readonly sends: number[];
  /** Each distinct request's wire digest and the script position that answered it. */
  readonly wires: { readonly digest: string; readonly step: number }[];
  /** The next script position to answer a new request. */
  cursor: number;
  /** Called with the advance a script step asks for before it answers. */
  advanceClock: (ms: number) => void;
}

export function newStoryteller(
  steps: readonly ScriptedStep[],
  advanceClock: (ms: number) => void,
): StorytellerState {
  return {
    steps,
    requests: [],
    sends: [],
    wires: [],
    cursor: 0,
    advanceClock,
  };
}

function textOf(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part: unknown) =>
        typeof part === 'object' && part !== null && 'text' in part
          ? String(part.text)
          : '',
      )
      .join('');
  }
  return '';
}

/** Agents hands the task to the model as the JSON `{ mission, input }`; the input is what the product composed. */
function taskInput(content: string): string {
  try {
    const task: unknown = JSON.parse(content);
    if (
      typeof task === 'object' &&
      task !== null &&
      'mission' in task &&
      'input' in task &&
      typeof task.input === 'string'
    ) {
      return task.input;
    }
  } catch {
    // Not the task envelope.
  }
  return content;
}

/** The decoded model input of one wire: system text, messages and the offered tool names. */
export function decodeWire(wire: Uint8Array): ModelRequest {
  const body: unknown = JSON.parse(DECODER.decode(wire));
  const record = typeof body === 'object' && body !== null ? body : {};
  const messages: unknown[] =
    'messages' in record && Array.isArray(record.messages)
      ? record.messages
      : [];
  const decoded = messages.map((message) => {
    const item = typeof message === 'object' && message !== null ? message : {};
    return {
      role: 'role' in item ? String(item.role) : '',
      content: 'content' in item ? taskInput(textOf(item.content)) : '',
    };
  });
  const offered: unknown[] =
    'tools' in record && Array.isArray(record.tools) ? record.tools : [];
  return {
    system: decoded
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n'),
    messages: decoded.filter((m) => m.role !== 'system'),
    tools: offered.flatMap((tool) =>
      typeof tool === 'object' &&
      tool !== null &&
      'function' in tool &&
      typeof tool.function === 'object' &&
      tool.function !== null &&
      'name' in tool.function
        ? [String(tool.function.name)]
        : [],
    ),
  };
}

function frame(id: string, delta: object, finish: string | null): string {
  return `data: ${JSON.stringify({
    id,
    object: 'chat.completion.chunk',
    created: 1711115037,
    model: MODEL,
    provider: 'OpenAI',
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;
}

const COST = '0.000123';

/** A streamed chat completion: the tool calls it asks for, or a plain answer. */
function completion(
  effectId: string,
  calls: readonly { name: string; input: unknown }[],
  options: { readonly headerId?: string; readonly lose?: boolean } = {},
): Response {
  const frames = [frame(effectId, { role: 'assistant', content: '' }, null)];
  calls.forEach((call, index) => {
    frames.push(
      frame(
        effectId,
        {
          tool_calls: [
            {
              index,
              id: `call-${effectId}-${String(index)}`,
              type: 'function',
              function: {
                name: call.name,
                arguments: JSON.stringify(call.input),
              },
            },
          ],
        },
        null,
      ),
    );
  });
  if (calls.length === 0) {
    frames.push(frame(effectId, { content: 'Done.' }, null));
  }
  frames.push(frame(effectId, {}, calls.length === 0 ? 'stop' : 'tool_calls'));
  frames.push(
    `data: ${JSON.stringify({
      id: effectId,
      object: 'chat.completion.chunk',
      created: 1711115037,
      model: MODEL,
      provider: 'OpenAI',
      choices: [],
      usage: {
        prompt_tokens: 4,
        completion_tokens: 3,
        total_tokens: 7,
        cost: Number(COST),
      },
    })}\n\n`,
  );
  frames.push('data: [DONE]\n\n');
  const headers = {
    'content-type': 'text/event-stream',
    'x-generation-id': options.headerId ?? effectId,
  };
  if (options.lose === true) {
    // The response is lost after the send: the stream breaks before any result arrives.
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error('the connection was lost'));
      },
    });
    return new Response(body, { status: 200, headers });
  }
  return new Response(ENCODER.encode(frames.join('')), {
    status: 200,
    headers,
  });
}

/** The supplier's record of one generation. */
function record(id: string, cost: string): Response {
  return new Response(
    JSON.stringify({
      data: {
        id,
        model: MODEL,
        provider_name: 'OpenAI',
        is_byok: false,
        cancelled: false,
        finish_reason: 'stop',
        native_tokens_prompt: 4,
        native_tokens_completion: 3,
        total_cost: 0,
      },
    }).replace('"total_cost":0', `"total_cost":${cost}`),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

type Kind = ScriptedStep['kind'];
const KIND_OF_EFFECT = new Map<string, { kind: Kind; cost: string | null }>();

/**
 * Records a request the first time its exact wire is seen (a resend is the same request) and
 * assigns it the next script step; returns its index. A request counts with zero sends until sent.
 */
export function register(state: StorytellerState, wire: Uint8Array): number {
  const digest = createHash('sha256').update(wire).digest('hex');
  const seen = state.wires.findIndex((w) => w.digest === digest);
  if (seen >= 0) {
    return seen;
  }
  let position = state.cursor;
  for (;;) {
    const next = state.steps[position];
    if (next?.kind !== 'advance_clock') {
      break;
    }
    state.advanceClock(next.ms);
    position += 1;
  }
  state.cursor = position + 1;
  const index = state.requests.length;
  state.requests.push(decodeWire(wire));
  state.sends[index] = 0;
  state.wires.push({ digest, step: position });
  return index;
}

/** The scripted invoker: Models' real transport and step invoker over the script. */
export async function scriptedInvoker(
  state: StorytellerState,
): Promise<Pick<StepInvoker, 'prepareWire' | 'invoke'>> {
  const transport = await createTransport({
    kind: 'scripted',
    baseURL: BASE,
    endpointPath: '/chat/completions',
    maxRequestBytes: 4 * 1024 * 1024,
    maxResponseBytes: 1024 * 1024,
    effectIdHeaders: ['x-generation-id'],
    script(wire) {
      const index = register(state, wire);
      state.sends[index] = (state.sends[index] ?? 0) + 1;
      return answer(state, state.wires[index]?.step ?? 0, index);
    },
    generation(id) {
      const found = KIND_OF_EFFECT.get(id);
      if (found === undefined || found.cost === null) {
        return new Response('unavailable', { status: 500 });
      }
      return record(id, found.cost);
    },
  });
  return createStepInvoker({
    transport,
    model: MODEL,
    routing: {
      only: ['openai'],
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
    },
    caps: {
      events: 8192,
      textUnits: 65536,
      metadataBytes: 512 * 1024,
      rawBytes: 2 * 1024 * 1024,
    },
    cleanupMs: 300,
  });
}

function answer(
  state: StorytellerState,
  position: number,
  index: number,
): Response {
  const step = state.steps[position];
  const effect = `gen-${String(index + 1)}-${Math.random().toString(36).slice(2, 10)}`;
  if (step === undefined) {
    return new Response('upstream error', { status: 500 });
  }
  if (step.kind === 'failure') {
    // A known failure: the supplier names the generation and its own record says nothing was charged.
    KIND_OF_EFFECT.set(effect, { kind: step.kind, cost: '0' });
    return new Response('upstream error', {
      status: 500,
      headers: { 'x-generation-id': effect },
    });
  }
  switch (step.kind) {
    case 'failure':
      // A step the supplier charged and recorded whose answer Models refuses (a call to a tool the
      // step does not offer), so the failure is known; a bare HTTP error would be unknown (MOD-18).
      KIND_OF_EFFECT.set(effect, { kind: step.kind, cost: COST });
      return completion(effect, [{ name: 'not_offered', input: {} }]);
    case 'tools':
      KIND_OF_EFFECT.set(effect, { kind: step.kind, cost: COST });
      return completion(effect, step.calls);
    case 'unknown_outcome':
      // The stream completes but the supplier's record of the charge cannot be read.
      KIND_OF_EFFECT.set(effect, { kind: step.kind, cost: null });
      return completion(effect, []);
    case 'lost_response':
      KIND_OF_EFFECT.set(effect, { kind: step.kind, cost: null });
      return completion(effect, [], { lose: true });
    case 'conflicting_effect_ids':
      KIND_OF_EFFECT.set(effect, { kind: step.kind, cost: COST });
      return completion(effect, [], { headerId: `${effect}-other` });
    case 'different_committed_result':
      // The supplier's record charges differently from what the stream reported.
      KIND_OF_EFFECT.set(effect, { kind: step.kind, cost: '0.5' });
      return completion(effect, []);
    case 'advance_clock':
      return new Response('upstream error', { status: 500 });
    default:
      return new Response('upstream error', { status: 500 });
  }
}
