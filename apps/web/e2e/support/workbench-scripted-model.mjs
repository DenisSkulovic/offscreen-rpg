// Workbench profile only: the shared scripted writer, plus two premise words that make an attempt
// stay running for a while or fail, so the panel can be watched in both states.
import { setTimeout as wait } from 'node:timers/promises';
import { script as reply } from '../../../../infra/development/scripted-model.mjs';

export const SLOW_PREMISE = 'The bell answers slowly.';
export const FAILING_PREMISE = 'The bell never answers.';
const SLOW_REPLY_MS = 10_000;

/** @param {Uint8Array} wire */
export function script(wire) {
  const request = new TextDecoder().decode(wire);
  if (request.includes(FAILING_PREMISE))
    return new Response('{"error":{"message":"scripted failure"}}', {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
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
