// Shared setup of the durable cases (see attempt.integration.ts).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { writerAdmissionPolicy } from '../../../src/writing/route-policy.js';
import { REPO_ROOT } from '../../fixtures/starter.js';
import { ROUTE } from '../launch-admission.harness.js';

// The Worker, test server and payload converter are not dependencies of this package: they
// are loaded from the packages that own them.
/* eslint-disable @typescript-eslint/no-explicit-any -- load worker and payload packages via createRequire */
const fromWorkerHost = createRequire(
  join(REPO_ROOT, 'apps/worker/package.json'),
);
const fromPayloads = createRequire(
  join(REPO_ROOT, 'packages/foundation/temporal-payloads/package.json'),
);
export const { Worker } = fromWorkerHost('@temporalio/worker');
export const { createDataConverter, KeyRing } = fromWorkerHost(
  '@offscreen/temporal-payloads',
);
export const { TestWorkflowEnvironment } = fromPayloads(
  '@temporalio/testing',
);

// The harness's caps are below one real step quote; this route funds a whole turn.
export const POLICY = writerAdmissionPolicy({
  ...ROUTE,
  capMicrousd: {
    initialization: '100000',
    opening: '100000',
    continuation: '100000',
  },
});
export const TASK_QUEUE = 'w607-durable';
export const PASSAGE = 'The bell rings once beneath the tide.';

export const logged: string[] = [];
export const sent: string[] = [];

/** One `submit_proposal` call, framed as the provider's completion stream. */
export function script(wire: Uint8Array): Response {
  const request = JSON.parse(new TextDecoder().decode(wire));
  const submit = request.tools?.find(
    (t: any) => t.function.name === 'submit_proposal',
  );
  assert.ok(submit, 'submit_proposal is not offered');
  const opening = 'passage' in submit.function.parameters.properties;
  sent.push(opening ? 'opening' : 'initialization');
  const proposal = {
    changes: [],
    privateRetain: [],
    releaseDrafts: [],
    ...(opening
      ? {
          passage: { kind: 'direct', text: PASSAGE },
          offeredIntentions: [
            { label: 'Go on', intent: 'Continue the scene.' },
          ],
        }
      : {}),
  };
  return completion([{ name: 'submit_proposal', input: proposal }]);
}

/** One completion that makes these tool calls, framed as the provider's stream. */
export function completion(
  calls: readonly { readonly name: string; readonly input: unknown }[],
): Response {
  const id = `gen-${randomUUID()}`;
  const head = {
    id,
    object: 'chat.completion.chunk',
    created: 1,
    model: ROUTE.modelId,
    provider: ROUTE.providerId,
  };
  const choice = (delta: unknown, finish: string | null) => ({
    ...head,
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  const frames = [
    choice({ role: 'assistant', content: '' }, null),
    choice(
      {
        tool_calls: calls.map((call, index) => ({
          index,
          id: `call-${sent.length}-${index}`,
          type: 'function',
          function: {
            name: call.name,
            arguments: JSON.stringify(call.input),
          },
        })),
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

/* eslint-enable @typescript-eslint/no-explicit-any -- end createRequire cross-package imports */
