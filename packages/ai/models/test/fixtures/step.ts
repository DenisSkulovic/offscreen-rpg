// The real provider client over the real live transport, with the network replaced by `provider.ts`.
import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { ProviderModelClient } from '../../src/execution/step/provider-model.client.js';
import type { StepRequest } from '../../src/execution/step/step.types.js';
import { GuardedTransportClient } from '../../src/execution/transport/guarded-transport.client.js';
import { OpenRouterClient } from '../../src/execution/transport/openrouter.client.js';
import { BOUNDS, KEY, MODEL, ROUTING } from './provider.js';

export function providerClient(): ProviderModelClient {
  const live = { kind: 'live', ...BOUNDS, apiKey: KEY } as const;
  const transport = new GuardedTransportClient(
    live,
    new OpenRouterClient(live),
  );
  return new ProviderModelClient(transport, MODEL, ROUTING);
}

export const tools: ToolSet = {
  read_record: tool({
    description: 'Read one record.',
    inputSchema: z.strictObject({ id: z.string() }),
  }),
  write_note: tool({
    description: 'Write one note.',
    inputSchema: z.strictObject({ text: z.string() }),
  }),
};

export const stepRequest = (over: Partial<StepRequest> = {}): StepRequest => ({
  instructions: 'Be brief.',
  messages: [{ role: 'user', content: 'hello' }],
  toolChoice: 'auto',
  tools,
  maxOutputTokens: 512,
  abortSignal: new AbortController().signal,
  ...over,
});

/** A step without tools. */
export const finalRequest = (over: Partial<StepRequest> = {}): StepRequest => {
  const { tools: _offered, ...rest } = stepRequest({
    toolChoice: 'none',
    ...over,
  });
  return rest;
};

/** A body that sends one text frame, then waits; `cancel` resolves unless told otherwise. `onRead` runs once that frame is read. */
export function stalledStream(
  options: { cancel?: 'never'; onRead?: () => void } = {},
): Response {
  const first = `data: ${JSON.stringify({
    id: 'gen-fixture-1',
    object: 'chat.completion.chunk',
    model: MODEL,
    choices: [
      {
        index: 0,
        delta: { role: 'assistant', content: 'par' },
        finish_reason: null,
      },
    ],
  })}\n\n`;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(first));
    },
    pull() {
      options.onRead?.();
      return new Promise<void>(() => undefined);
    },
    cancel() {
      return options.cancel === 'never'
        ? new Promise<void>(() => undefined)
        : undefined;
    },
  });
  return new Response(body, {
    headers: { 'content-type': 'text/event-stream' },
  });
}
