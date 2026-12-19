// The provider-free sender (local development and e2e) of `MODELS_SCRIPT_MODULE`: one Story Play `submit`
// call framed as the provider's completion stream, with the supplier's generation id and cost. Every call is
// recorded. A request that does not offer `submit` is refused.
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';

let calls = 0;

/** @param {Uint8Array} wire */
export function script(wire) {
  const log = process.env.OFFSCREEN_E2E_MODEL_LOG;
  let call = ++calls;
  if (log) {
    appendFileSync(log, `${wire.byteLength}\n`);
    call = readFileSync(log, 'utf8').split('\n').filter(Boolean).length;
  }
  const request = JSON.parse(new TextDecoder().decode(wire));
  const offered = request.tools?.some(
    (tool) => tool.function.name === 'submit',
  );
  if (!offered)
    return new Response('{"error":{"message":"no scripted reply"}}', {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  // One renewed Story Play proposal (SP-61): the passage as text, three options, no Library change.
  const proposal = {
    passage: {
      text: `The bell rings beneath the tide (scripted reply ${call}).`,
    },
    options: [
      { label: 'Go down to the water' },
      { label: 'Wake the keeper' },
      { label: 'Wait for the bell' },
    ],
    publish: [],
    remove: [],
    atHand: [],
  };
  const id = `gen-${randomUUID()}`;
  const head = {
    id,
    object: 'chat.completion.chunk',
    created: 1,
    model: 'e2e/scripted',
    provider: 'e2e-provider',
  };
  const choice = (delta, finish) => ({
    ...head,
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  const frames = [
    choice({ role: 'assistant', content: '' }, null),
    choice(
      {
        tool_calls: [
          {
            index: 0,
            id: `call-${call}`,
            type: 'function',
            function: {
              name: 'submit',
              arguments: JSON.stringify(proposal),
            },
          },
        ],
      },
      null,
    ),
    choice({}, 'tool_calls'),
    {
      ...head,
      choices: [],
      usage: {
        prompt_tokens: 4,
        completion_tokens: 3,
        total_tokens: 7,
        cost: 0.000001,
      },
    },
  ];
  return new Response(
    `${frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')}data: [DONE]\n\n`,
    {
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'x-generation-id': id },
    },
  );
}

/**
 * The scripted provider's record of one of its generations (WRK-50), as the supplier's generation
 * lookup returns it: the same model, provider and cost as the reply, so Models qualifies the charge.
 * @param {string} id
 */
export function generation(id) {
  if (!id.startsWith('gen-')) {
    return new Response('not found', { status: 404 });
  }
  return new Response(
    JSON.stringify({
      data: {
        id,
        model: 'e2e/scripted',
        provider_name: 'e2e-provider',
        is_byok: false,
        cancelled: false,
        finish_reason: 'tool_calls',
        native_tokens_prompt: 4,
        native_tokens_completion: 3,
        total_cost: 0.000001,
      },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}
