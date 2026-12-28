// A scripted provider behind Models' real scripted transport and step invoker: every model call is
// a real prepared wire, one permit and at most one send. Send N answers with step N of the script;
// there is no network and no provider call.
import {
  createModelServices,
  type StepInvocationService,
} from '@offscreen/models/execution';

const BASE = 'https://scripted.invalid/api/v1';
const MODEL = 'openai/gpt-4o-mini';
const ENCODER = new TextEncoder();
const COST = '0.000123';

export type Step =
  /** A plain answer, charged; a `cost` of null leaves the reply without a stated one. */
  | {
      readonly kind: 'answer';
      readonly text?: string;
      readonly cost?: string | null;
    }
  /** The model asks for these tool calls, charged. */
  | {
      readonly kind: 'tools';
      readonly calls: readonly { name: string; input: unknown }[];
    }
  /** The stream completes without any usage block. */
  | { readonly kind: 'unknown_outcome' }
  /** The stream names two different generation ids. */
  | { readonly kind: 'conflicting_ids' }
  /** The stream names its generation, then breaks before any result. */
  | { readonly kind: 'lost_response' };

export interface Scripted {
  readonly invoker: Pick<StepInvocationService, 'prepareWire' | 'invoke'>;
  /** Wires the provider received. */
  sends(): number;
  /** Reads of the supplier's generation record. */
  reads(): number;
  /** The generation id of each send, in order. */
  effectIds(): readonly string[];
}

/** The cost the reply states, if it states one. */
function statedCost(step: Step): { readonly cost?: number } {
  const cost = step.kind === 'answer' ? step.cost : undefined;
  return cost === null ? {} : { cost: Number(cost ?? COST) };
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

function completion(
  effectId: string,
  step: Step,
  headerId: string = effectId,
): Response {
  const calls = step.kind === 'tools' ? step.calls : [];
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
    frames.push(
      frame(
        effectId,
        { content: step.kind === 'answer' ? (step.text ?? 'Done.') : 'Done.' },
        null,
      ),
    );
  }
  frames.push(frame(effectId, {}, calls.length === 0 ? 'stop' : 'tool_calls'));
  if (step.kind !== 'unknown_outcome') {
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
          ...statedCost(step),
        },
      })}\n\n`,
    );
  }
  frames.push('data: [DONE]\n\n');
  const headers = {
    'content-type': 'text/event-stream',
    'x-generation-id': headerId,
  };
  if (step.kind === 'lost_response') {
    return new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.error(new Error('the connection was lost'));
        },
      }),
      { status: 200, headers },
    );
  }
  return new Response(ENCODER.encode(frames.join('')), {
    status: 200,
    headers,
  });
}

/** The supplier's record of one generation: its cost, or nothing readable. */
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
        total_cost: Number(cost),
      },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

export function scripted(steps: readonly Step[]): Scripted {
  const ids: string[] = [];
  let reads = 0;
  const costs = new Map<string, string | null>();
  const invoker = createModelServices({
    transport: {
      kind: 'scripted',
      baseURL: BASE,
      endpointPath: '/chat/completions',
      maxRequestBytes: 4 * 1024 * 1024,
      maxResponseBytes: 1024 * 1024,
      effectIdHeaders: ['x-generation-id'],
      script() {
        const step = steps[ids.length];
        const effectId = `gen-${String(ids.length + 1)}-${crypto.randomUUID().slice(0, 8)}`;
        ids.push(effectId);
        if (step === undefined) {
          return new Response('upstream error', { status: 500 });
        }
        costs.set(
          effectId,
          step.kind === 'unknown_outcome' || step.kind === 'lost_response'
            ? null
            : COST,
        );
        return completion(
          effectId,
          step,
          step.kind === 'conflicting_ids' ? `${effectId}-other` : effectId,
        );
      },
      generation(id) {
        reads += 1;
        const cost = costs.get(id);
        return cost === undefined || cost === null
          ? new Response('unavailable', { status: 500 })
          : record(id, cost);
      },
    },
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
  }).steps;
  return {
    invoker,
    sends: () => ids.length,
    reads: () => reads,
    effectIds: () => ids,
  };
}
