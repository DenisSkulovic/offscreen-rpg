// What a request looks like on the wire, and the spans the AI SDK records.
import { OpenTelemetry } from '@ai-sdk/otel';
import { context } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { registerTelemetry } from 'ai';
import { onTestFinished } from 'vitest';
import { z } from 'zod';

const wireBody = z.looseObject({
  model: z.string(),
  provider: z.unknown().optional(),
  usage: z.unknown().optional(),
  stream: z.unknown(),
  max_tokens: z.number(),
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
  response_format: z.object({ type: z.string() }).loose().optional(),
  tool_choice: z.unknown().optional(),
  tools: z.array(z.record(z.string(), z.unknown())).optional(),
});
export type WireBody = z.infer<typeof wireBody>;

export function readWire(bytes: Uint8Array): WireBody {
  return wireBody.parse(JSON.parse(Buffer.from(bytes).toString('utf8')));
}

/** Records the spans of the AI SDK until the case ends, as in production, where tracing registers a context manager. */
export function recordSpans(): InMemorySpanExporter {
  const spans = new InMemorySpanExporter();
  const tracer = new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(spans)],
  }).getTracer('models-spec');
  const before = globalThis.AI_SDK_TELEMETRY_INTEGRATIONS;
  context.setGlobalContextManager(
    new AsyncLocalStorageContextManager().enable(),
  );
  globalThis.AI_SDK_TELEMETRY_INTEGRATIONS = [];
  registerTelemetry(new OpenTelemetry({ tracer }));
  onTestFinished(() => {
    context.disable();
    globalThis.AI_SDK_TELEMETRY_INTEGRATIONS = before;
  });
  return spans;
}
