// Shared setup of the durable cases (see attempt.integration.ts).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDataConverter, KeyRing } from '@offscreen/temporal-payloads';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { writerAdmissionPolicy } from '../../../../src/legacy/writing/route-policy.js';
import { ROUTE } from '../launch-admission.harness.js';

export { Worker, TestWorkflowEnvironment, createDataConverter, KeyRing };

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

/** Absolute-path Temporal CLI for durable integration tests. */
export function requireTemporalCli(): string {
  const cli = process.env.TEMPORAL_CLI;
  if (!cli?.startsWith('/')) {
    assert.fail('TEMPORAL_CLI is required');
  }
  return cli;
}

export const logged: string[] = [];
export const sent: string[] = [];

interface WireToolFunction {
  readonly name: string;
  readonly parameters: {
    readonly properties: Record<string, unknown>;
  };
}

interface WireTool {
  readonly function: WireToolFunction;
}

interface WireChatRequest {
  readonly tools?: readonly WireTool[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isWireToolFunction(value: unknown): value is WireToolFunction {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    isRecord(value.parameters) &&
    isRecord(value.parameters.properties)
  );
}

function isWireTool(value: unknown): value is WireTool {
  return isRecord(value) && isWireToolFunction(value.function);
}

function parseWireRequest(wire: Uint8Array): WireChatRequest {
  const parsed: unknown = JSON.parse(new TextDecoder().decode(wire));
  if (!isRecord(parsed)) {
    throw new TypeError('request body is not an object');
  }
  const tools = parsed.tools;
  if (tools === undefined) {
    return {};
  }
  if (!Array.isArray(tools) || !tools.every(isWireTool)) {
    throw new TypeError('request tools are not well formed');
  }
  return { tools };
}

/** One `submit_proposal` call, framed as the provider's completion stream. */
export function script(wire: Uint8Array): Response {
  const request = parseWireRequest(wire);
  const submit = request.tools?.find(
    (tool) => tool.function.name === 'submit_proposal',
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
          id: `call-${String(sent.length)}-${String(index)}`,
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
