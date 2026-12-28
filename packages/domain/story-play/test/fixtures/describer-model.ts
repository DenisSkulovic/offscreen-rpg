// The model that describes a scene, behind Models' real scripted transport: every answer is a real
// prepared wire, one permit and one send.
import {
  createModelServices,
  type ModelServices,
} from '@offscreen/models/execution';
import { decodeWire } from './scripted-model.js';
import type { ModelRequest } from './harness.js';
import type { WriterModels } from '../../src/story/writer-model.types.js';
import type { WriterRoute } from '../../src/schemas/writer-routes.schema.js';
import { toDescriberSettings } from '../../src/illustrations/illustration-description.rules.js';

/** The description's cost, as the supplier states it. */
export const DESCRIPTION_COST_USD = 0.000123;

/** What the model does with a request: answers with this text, or refuses it. */
export type DescriberReply = { readonly text: string } | 'refuses';

export interface Describer {
  readonly models: WriterModels;
  /** Every request that was sent, in order. */
  readonly requests: readonly ModelRequest[];
  reply: DescriberReply;
  /** How many of the next calls end before anything is sent. */
  unsent: number;
  /** Runs when a request has arrived, before it is answered. */
  onRequest: () => void;
}

function answer(text: string, model: string): Response {
  const id = `gen-${crypto.randomUUID()}`;
  const head = {
    id,
    object: 'chat.completion.chunk',
    created: 1711115037,
    model,
    provider: 'OpenAI',
  };
  const choice = (delta: object, finish: string | null) => ({
    ...head,
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  const frames = [
    choice({ role: 'assistant', content: text }, null),
    choice({}, 'stop'),
    {
      ...head,
      choices: [],
      usage: {
        prompt_tokens: 4,
        completion_tokens: 3,
        total_tokens: 7,
        cost: DESCRIPTION_COST_USD,
      },
    },
  ].map((frame) => `data: ${JSON.stringify(frame)}\n\n`);
  return new Response(`${frames.join('')}data: [DONE]\n\n`, {
    status: 200,
    headers: { 'content-type': 'text/event-stream', 'x-generation-id': id },
  });
}

/** The model's steps, of which the first ones are proven unsent while the describer says so. */
const stepsOf = (
  steps: ModelServices['steps'],
  describer: () => Describer,
): Pick<ModelServices['steps'], 'prepareWire' | 'invoke'> => ({
  prepareWire: (request) => steps.prepareWire(request),
  invoke: (request, context) => {
    if (describer().unsent === 0) {
      return steps.invoke(request, context);
    }
    describer().unsent -= 1;
    return Promise.resolve({
      result: { kind: 'refused', code: 'not_sent' },
      possiblySent: false,
      cleanup: 'confirmed',
    });
  },
});

/** The scripted mode's describer on this route. */
export function describerOn(route: WriterRoute): Describer {
  const requests: ModelRequest[] = [];
  const model = createModelServices({
    settings: toDescriberSettings(route),
    transport: {
      kind: 'scripted',
      script: (wire) => {
        requests.push(decodeWire(wire));
        describer.onRequest();
        const { reply } = describer;
        return reply === 'refuses'
          ? new Response('upstream error', { status: 500 })
          : answer(reply.text, route.modelId);
      },
      generation: () => new Response('unavailable', { status: 500 }),
    },
    cleanupMs: 300,
  });
  const describer: Describer = {
    models: {
      scripted: { ...model, steps: stepsOf(model.steps, () => describer) },
    },
    requests,
    reply: { text: 'A lamp on a wooden table at dusk.' },
    unsent: 0,
    onRequest: () => undefined,
  };
  return describer;
}
