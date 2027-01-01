// A separate, default-off tracer for metadata spans whose every name, attribute key and string
// value comes from a vocabulary its caller declares. It never registers globally.
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  AlwaysOnSampler,
  BasicTracerProvider,
  BatchSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { AgentTracer } from './agent-tracer.client.js';
import { decideAgentTracing } from './agent-tracing.rules.js';
import type {
  AgentTracing,
  AgentTracingDiagnostic,
  StartAgentTracingOptions,
} from './agent-tracing.types.js';
import { ObservedExporter } from './observed-exporter.client.js';

export type {
  AgentTracing,
  StartAgentTracingOptions,
} from './agent-tracing.types.js';

const BATCH = {
  maxQueueSize: 1024,
  maxExportBatchSize: 128,
  exportTimeoutMillis: 3000,
  scheduledDelayMillis: 5000,
} as const;
export function startAgentTracing(
  options: StartAgentTracingOptions,
): AgentTracing | undefined {
  const report = (code: AgentTracingDiagnostic) => {
    try {
      options.onDiagnostic?.(code);
    } catch {
      // A failing diagnostic callback changes nothing.
    }
  };
  // eslint-disable-next-line no-restricted-properties -- the exporter reads its headers from this process's environment
  const decision = decideAgentTracing(options, process.env);
  if (decision.kind !== 'start') {
    if (decision.kind === 'refused') {
      report(decision.diagnostic);
    }
    return undefined;
  }
  const { endpoint, apiKey } = decision;

  const exporter = new ObservedExporter(
    new OTLPTraceExporter({
      url: endpoint,
      timeoutMillis: BATCH.exportTimeoutMillis,
      headers: { Authorization: `Bearer ${apiKey}` },
    }),
  );
  const provider = new BasicTracerProvider({
    resource: resourceFromAttributes({
      'service.name': options.serviceName,
      'openinference.project.name': options.projectName,
    }),
    sampler: new AlwaysOnSampler(),
    spanProcessors: [new BatchSpanProcessor(exporter, BATCH)],
  });
  return new AgentTracer(provider, exporter, options.vocabulary, report);
}
