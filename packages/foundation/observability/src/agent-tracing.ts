// A separate, default-off tracer for metadata spans whose every name, attribute key and string
// value comes from a vocabulary its caller declares. It never registers globally.
import { SpanStatusCode, type Tracer } from '@opentelemetry/api';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  AlwaysOnSampler,
  BasicTracerProvider,
  BatchSpanProcessor,
  type ReadableSpan,
  type SpanExporter,
} from '@opentelemetry/sdk-trace-base';
import { boundedShutdown } from './shutdown.js';

export type AgentTracingDiagnostic =
  | 'agent_tracing_config_invalid'
  | 'agent_tracing_span_rejected'
  | 'agent_tracing_shutdown_failed';

/** The value an attribute may take. There is no free-text rule. */
export type AttributeRule =
  | { readonly type: 'enum'; readonly values: readonly string[] }
  | { readonly type: 'integer'; readonly min: number; readonly max: number }
  | { readonly type: 'uuid' }
  | { readonly type: 'decimal' };

export interface SpanDeclaration {
  /** The OpenInference span kind, for example `LLM`, `TOOL` or `CHAIN`. */
  readonly kind: string;
  readonly attributes: Readonly<Record<string, AttributeRule>>;
}

/** Every span name the caller may record, with its declaration. */
export type TraceVocabulary = Readonly<Record<string, SpanDeclaration>>;

export interface MetadataRecord {
  readonly name: string;
  readonly startedAtMs: number;
  readonly endedAtMs: number;
  readonly failed: boolean;
  /** An `undefined` value means the attribute is absent. */
  readonly attributes: Readonly<Record<string, string | number | undefined>>;
}

export interface AgentTracing {
  record(record: MetadataRecord): void;
  shutdown(): Promise<void>;
}

export interface StartAgentTracingOptions {
  readonly endpoint?: string | undefined;
  readonly apiKey?: string | undefined;
  readonly serviceName: string;
  readonly projectName: string;
  readonly vocabulary: TraceVocabulary;
  readonly onDiagnostic?: ((code: AgentTracingDiagnostic) => void) | undefined;
}

const BATCH = {
  maxQueueSize: 128,
  maxExportBatchSize: 16,
  exportTimeoutMillis: 3000,
  scheduledDelayMillis: 5000,
} as const;
const MAX_API_KEY_LENGTH = 512;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DECIMAL = /^(0|[1-9]\d{0,17})(\.\d{1,18})?$/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost']);

function isAcceptedEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.username || url.password) {
    return false;
  }
  // A bearer key travels in clear only to this machine.
  return (
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))
  );
}

/** A header value: printable ASCII without spaces. */
function isAcceptedKey(apiKey: string): boolean {
  return apiKey.length <= MAX_API_KEY_LENGTH && /^[\x21-\x7e]+$/.test(apiKey);
}

/** The native exporter would add these to every request, whatever the options say. */
function hasAmbientExporterHeaders(): boolean {
  return [
    process.env.OTEL_EXPORTER_OTLP_HEADERS,
    process.env.OTEL_EXPORTER_OTLP_TRACES_HEADERS,
  ].some((headers) => headers?.trim());
}

function accepts(rule: AttributeRule, value: string | number): boolean {
  if (rule.type === 'integer') {
    return (
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= rule.min &&
      value <= rule.max
    );
  }
  return typeof value === 'string' && acceptsText(rule, value);
}

function acceptsText(
  rule: Exclude<AttributeRule, { type: 'integer' }>,
  value: string,
): boolean {
  switch (rule.type) {
    case 'enum':
      return rule.values.includes(value);
    case 'uuid':
      return UUID.test(value);
    case 'decimal':
      return DECIMAL.test(value);
  }
}

/** The entry for `key` only when it is the map's own: never an inherited property. */
function own<T>(map: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

function hasValidTimes(record: MetadataRecord): boolean {
  return (
    Number.isFinite(record.startedAtMs) &&
    Number.isFinite(record.endedAtMs) &&
    record.endedAtMs >= record.startedAtMs
  );
}

/** The span's attributes, or `undefined` when anything about the record is not declared. */
function admittedAttributes(
  vocabulary: TraceVocabulary,
  record: MetadataRecord,
): Record<string, string | number> | undefined {
  const declaration = own(vocabulary, record.name);
  if (!declaration || !hasValidTimes(record)) {
    return undefined;
  }
  const attributes: Record<string, string | number> = {
    'openinference.span.kind': declaration.kind,
  };
  for (const [key, value] of Object.entries(record.attributes)) {
    if (value === undefined) {
      continue;
    }
    const rule = own(declaration.attributes, key);
    if (!rule || !accepts(rule, value)) {
      return undefined;
    }
    attributes[key] = value;
  }
  return attributes;
}

/** `ExportResultCode.SUCCESS` is 0; compared as a number so duplicate API enum copies do not clash. */
function exportFailed(code: number): boolean {
  return code !== 0;
}

/** Remembers whether any export failed, so shutdown can report it. */
function observedExporter(exporter: SpanExporter) {
  let failed = false;
  const observed: SpanExporter = {
    export(spans: ReadableSpan[], done: Parameters<SpanExporter['export']>[1]) {
      exporter.export(spans, (result) => {
        if (exportFailed(result.code)) {
          failed = true;
        }
        done(result);
      });
    },
    shutdown: () => exporter.shutdown(),
    forceFlush: () => exporter.forceFlush?.() ?? Promise.resolve(),
  };
  return { observed, failed: () => failed };
}

function isAcceptedConfig(endpoint: string, apiKey: string): boolean {
  return (
    isAcceptedEndpoint(endpoint) &&
    isAcceptedKey(apiKey) &&
    !hasAmbientExporterHeaders()
  );
}

/** `record` of a running tracer: admitted records become spans, the first refusal is reported. */
function recorder(
  provider: BasicTracerProvider,
  vocabulary: TraceVocabulary,
  report: (code: AgentTracingDiagnostic) => void,
  stopped: () => boolean,
): AgentTracing['record'] {
  // The API Tracer, not the SDK's CJS copy: SpanStatusCode then matches setStatus.
  const tracer: Tracer = provider.getTracer('offscreen-agent-metadata');
  let reportedRejection = false;
  return (record) => {
    if (stopped()) {
      return;
    }
    let attributes: Record<string, string | number> | undefined;
    try {
      attributes = admittedAttributes(vocabulary, record);
    } catch {
      // A malformed record is dropped like an undeclared one.
    }
    try {
      if (!attributes) {
        if (!reportedRejection) {
          reportedRejection = true;
          report('agent_tracing_span_rejected');
        }
        return;
      }
      const span = tracer.startSpan(record.name, {
        root: true,
        startTime: record.startedAtMs,
        attributes,
      });
      if (record.failed) {
        span.setStatus({ code: SpanStatusCode.ERROR });
      }
      span.end(record.endedAtMs);
    } catch {
      // Recording never affects the caller.
    }
  };
}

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
  const { endpoint, apiKey } = options;
  if (!endpoint && !apiKey) {
    return undefined;
  }
  if (!endpoint || !apiKey || !isAcceptedConfig(endpoint, apiKey)) {
    report('agent_tracing_config_invalid');
    return undefined;
  }

  const exporter = observedExporter(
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
    spanProcessors: [new BatchSpanProcessor(exporter.observed, BATCH)],
  });
  let stopped: Promise<void> | undefined;
  return {
    record: recorder(provider, options.vocabulary, report, () => !!stopped),
    shutdown() {
      stopped ??= boundedShutdown(() => provider.shutdown()).then(
        (finished) => {
          if (!finished || exporter.failed()) {
            report('agent_tracing_shutdown_failed');
          }
        },
      );
      return stopped;
    },
  };
}
