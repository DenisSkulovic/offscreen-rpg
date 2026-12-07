// The test-owned sender of `MODELS_SCRIPT_MODULE`: one `submit_proposal` call framed as the provider's
// completion stream, as in `story-play/test/integration/durable/attempt.integration.ts`. Every call is
// recorded. A request that does not offer `submit_proposal` is refused.
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';

interface Tool {
  function: { name: string; parameters: { properties: object } };
}

export function script(wire: Uint8Array): Response {
  const log = process.env.OFFSCREEN_E2E_MODEL_LOG;
  let call = 1;
  if (log) {
    appendFileSync(log, `${wire.byteLength}\n`);
    call = readFileSync(log, 'utf8').split('\n').filter(Boolean).length;
  }
  const request = JSON.parse(new TextDecoder().decode(wire)) as {
    model: string;
    tools?: Tool[];
  };
  const submit = request.tools?.find(
    (tool) => tool.function.name === 'submit_proposal',
  );
  if (!submit)
    return new Response('{"error":{"message":"no scripted reply"}}', {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  const narrates = 'passage' in submit.function.parameters.properties;
  const proposal = {
    changes: [],
    privateRetain: [],
    releaseDrafts: [],
    ...(narrates
      ? {
          passage: {
            kind: 'direct',
            text: `The bell rings beneath the tide (scripted reply ${call}).`,
          },
          offeredIntentions: [
            { label: 'Go down to the water', intent: 'Walk to the shore.' },
            { label: 'Wake the keeper', intent: 'Rouse the keeper.' },
            { label: 'Wait for the bell', intent: 'Stay and listen.' },
          ],
        }
      : {}),
  };
  const id = `gen-${randomUUID()}`;
  const head = {
    id,
    object: 'chat.completion.chunk',
    created: 1,
    model: 'e2e/scripted',
    provider: 'e2e-provider',
  };
  const choice = (delta: unknown, finish: string | null) => ({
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
              name: 'submit_proposal',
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
