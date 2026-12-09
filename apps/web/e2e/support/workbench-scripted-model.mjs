// Workbench profile only: the shared scripted writer, plus two premise words that make an attempt
// stay running for a while or fail, so the panel can be watched in both states.
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { script as reply } from '../../../../infra/development/scripted-model.mjs';

export const SLOW_PREMISE = 'The bell answers slowly.';
export const FAILING_PREMISE = 'The bell never answers.';
const SLOW_REPLY_MS = 10_000;

/** A complete, billed reply that proposes nothing, so the attempt fails with its cost known. */
function replyWithoutProposal() {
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
    choice({ role: 'assistant', content: 'No bell.' }, null),
    choice({}, 'stop'),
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

/** @param {Uint8Array} wire */
export function script(wire) {
  const request = new TextDecoder().decode(wire);
  if (request.includes(FAILING_PREMISE)) return replyWithoutProposal();
  const response = reply(wire);
  if (!request.includes(SLOW_PREMISE)) return response;
  const body = new ReadableStream({
    async start(controller) {
      await wait(SLOW_REPLY_MS);
      controller.enqueue(new Uint8Array(await response.arrayBuffer()));
      controller.close();
    },
  });
  return new Response(body, response);
}
