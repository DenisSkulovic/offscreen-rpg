import {
  type Context,
  isSpanContextValid,
  SpanKind,
  SpanStatusCode,
  type Tracer,
} from '@opentelemetry/api';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  AlwaysOnSampler,
  BasicTracerProvider,
  BatchSpanProcessor,
  type ReadableSpan,
  type Span,
  type SpanProcessor,
} from '@opentelemetry/sdk-trace-base';

export type AgentTracingDiagnostic =
  | 'agent_tracing_config_invalid'
  | 'agent_tracing_span_rejected'
  | 'agent_tracing_shutdown_failed';

export interface AgentTracing {
  readonly tracer: Tracer;
  rejectedSpanCount(): number;
  shutdown(): Promise<void>;
}

export interface StartAgentTracingOptions {
  readonly deployment: string | undefined;
  readonly endpoint?: string | undefined;
  readonly apiKey?: string | undefined;
  readonly onDiagnostic?: ((code: AgentTracingDiagnostic) => void) | undefined;
}

const SCOPE_NAME = 'offscreen-agent-metadata';

// Admitted span names, each with the one OpenInference kind it may carry.
const SPAN_KIND_BY_NAME = new Map([
  ['story.bind', 'CHAIN'],
  ['story.generate', 'LLM'],
  ['story.tool', 'TOOL'],
  ['story.seal', 'TOOL'],
  ['story.close', 'CHAIN'],
  ['story.publish', 'CHAIN'],
  ['story.recover', 'CHAIN'],
  ['story.release', 'CHAIN'],
  ['story.abandon', 'CHAIN'],
  ['story.opening', 'CHAIN'],
  ['story.reconcile', 'CHAIN'],
]);

const OUTCOMES = new Set([
  'answer',
  'proposals',
  'ok',
  'refused',
  'failed',
  'unknown',
  'cancelled',
  'recoverable',
  'denied',
  'bound',
  'held',
  'sealed',
  'published',
  'failed_known',
  'close_refused',
  'completed',
]);

const COVERAGE_VALUES = new Set(['partial', 'observed']);

const RESOURCE_ATTRS = {
  'service.name': 'game-worker',
  'openinference.project.name': 'offscreen-development',
} as const;

const ALLOWED_SCOPE_KEYS = new Set([
  'name',
  'version',
  'schemaUrl',
  'attributes',
  'droppedAttributesCount',
]);

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const MAX_API_KEY_LENGTH = 512;
const MAX_POSITIVE_INT = 2_147_483_647;

const BATCH_OPTIONS = {
  maxQueueSize: 128,
  maxExportBatchSize: 16,
  exportTimeoutMillis: 3000,
  scheduledDelayMillis: 5000,
} as const;

const EXPORT_TIMEOUT_MS = 3000;

type SerializableScope = {
  readonly name?: string;
  readonly version?: string;
  readonly schemaUrl?: string;
  readonly attributes?: Readonly<Record<string, unknown>>;
  readonly droppedAttributesCount?: number;
  readonly [extra: string]: unknown;
};

function isHrTime(value: unknown): value is [number, number] {
  if (!Array.isArray(value) || value.length !== 2) {
    return false;
  }
  const [seconds, nanos] = value;
  return (
    Number.isInteger(seconds) &&
    Number.isInteger(nanos) &&
    seconds >= 0 &&
    nanos >= 0 &&
    nanos < 1_000_000_000
  );
}

function hrTimeGte(left: [number, number], right: [number, number]): boolean {
  return left[0] > right[0] || (left[0] === right[0] && left[1] >= right[1]);
}

function hasNonemptyTraceState(
  traceState: { serialize(): string } | undefined,
): boolean {
  if (traceState === undefined) {
    return false;
  }
  try {
    return traceState.serialize().trim().length > 0;
  } catch {
    return true;
  }
}

function isValidSpanContext(
  context: ReturnType<ReadableSpan['spanContext']> | undefined,
): boolean {
  if (context === undefined) {
    return true;
  }
  if (!isSpanContextValid(context)) {
    return false;
  }
  if (context.traceFlags !== 0 && context.traceFlags !== 1) {
    return false;
  }
  if (context.isRemote !== undefined && typeof context.isRemote !== 'boolean') {
    return false;
  }
  return !hasNonemptyTraceState(context.traceState);
}

function isExactResource(span: ReadableSpan): boolean {
  if (span.resource.schemaUrl !== undefined) {
    return false;
  }
  if (span.resource.asyncAttributesPending === true) {
    return false;
  }
  const attributes = span.resource.attributes;
  const keys = Object.keys(attributes);
  if (keys.length !== 2) {
    return false;
  }
  return (
    attributes['service.name'] === RESOURCE_ATTRS['service.name'] &&
    attributes['openinference.project.name'] ===
      RESOURCE_ATTRS['openinference.project.name']
  );
}

function scopeHasUnexpectedFields(scope: SerializableScope): boolean {
  for (const key of Object.keys(scope)) {
    if (!ALLOWED_SCOPE_KEYS.has(key)) {
      return true;
    }
  }
  return false;
}

function scopeHasNonemptyAttributes(
  attributes: Readonly<Record<string, unknown>> | undefined,
): boolean {
  if (attributes === undefined) {
    return false;
  }
  return Object.keys(attributes).length > 0;
}

function isExactScope(span: ReadableSpan): boolean {
  const scope = span.instrumentationScope as SerializableScope;
  if (scopeHasUnexpectedFields(scope)) {
    return false;
  }
  if (scope.name !== SCOPE_NAME) {
    return false;
  }
  if (scope.version !== undefined || scope.schemaUrl !== undefined) {
    return false;
  }
  if (scopeHasNonemptyAttributes(scope.attributes)) {
    return false;
  }
  if (
    scope.droppedAttributesCount !== undefined &&
    scope.droppedAttributesCount !== 0
  ) {
    return false;
  }
  return true;
}

function isValidOpenInferenceKind(name: string, value: unknown): boolean {
  return typeof value === 'string' && value === SPAN_KIND_BY_NAME.get(name);
}

function isValidAttemptId(value: unknown): boolean {
  return typeof value === 'string' && UUID.test(value);
}

function isValidPositiveBoundedInt(value: unknown): boolean {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= MAX_POSITIVE_INT
  );
}

function isValidNonnegativeTokenCount(value: unknown): boolean {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= MAX_POSITIVE_INT
  );
}

function isValidAttributes(name: string, span: ReadableSpan): boolean {
  const attributes = span.attributes;
  const keys = Object.keys(attributes);
  if (!keys.includes('openinference.span.kind')) {
    return false;
  }
  for (const key of keys) {
    const value = attributes[key];
    switch (key) {
      case 'openinference.span.kind':
        if (!isValidOpenInferenceKind(name, value)) {
          return false;
        }
        break;
      case 'offscreen.attempt_id':
        if (!isValidAttemptId(value)) {
          return false;
        }
        break;
      case 'offscreen.step_ordinal':
      case 'offscreen.try':
        if (!isValidPositiveBoundedInt(value)) {
          return false;
        }
        break;
      case 'offscreen.outcome':
        if (typeof value !== 'string' || !OUTCOMES.has(value)) {
          return false;
        }
        break;
      case 'offscreen.coverage':
        if (typeof value !== 'string' || !COVERAGE_VALUES.has(value)) {
          return false;
        }
        break;
      case 'offscreen.input_tokens':
      case 'offscreen.output_tokens':
        if (!isValidNonnegativeTokenCount(value)) {
          return false;
        }
        break;
      default:
        return false;
    }
  }
  return true;
}

export function isAdmittedSpan(span: ReadableSpan): boolean {
  if (!span.ended) {
    return false;
  }
  if (!SPAN_KIND_BY_NAME.has(span.name)) {
    return false;
  }
  if (span.kind !== SpanKind.INTERNAL) {
    return false;
  }
  if (!isValidSpanContext(span.spanContext())) {
    return false;
  }
  if (!isValidSpanContext(span.parentSpanContext)) {
    return false;
  }
  if (!isHrTime(span.startTime) || !isHrTime(span.endTime)) {
    return false;
  }
  if (!hrTimeGte(span.endTime, span.startTime)) {
    return false;
  }
  if (
    span.status.code !== SpanStatusCode.UNSET &&
    span.status.code !== SpanStatusCode.OK &&
    span.status.code !== SpanStatusCode.ERROR
  ) {
    return false;
  }
  if (span.status.message !== undefined && span.status.message.length > 0) {
    return false;
  }
  if (span.links.length > 0 || span.events.length > 0) {
    return false;
  }
  if (
    span.droppedAttributesCount !== 0 ||
    span.droppedEventsCount !== 0 ||
    span.droppedLinksCount !== 0
  ) {
    return false;
  }
  if (!isExactResource(span) || !isExactScope(span)) {
    return false;
  }
  return isValidAttributes(span.name, span);
}

function isValidCollectorEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:') {
    return false;
  }
  if (url.hostname !== '127.0.0.1') {
    return false;
  }
  if (url.username || url.password) {
    return false;
  }
  if (url.pathname !== '/v1/traces') {
    return false;
  }
  if (url.search || url.hash) {
    return false;
  }
  const port = Number(url.port);
  return Number.isInteger(port) && port >= 1024 && port <= 65535;
}

function isValidApiKey(apiKey: string): boolean {
  if (apiKey.length === 0 || apiKey.length > MAX_API_KEY_LENGTH) {
    return false;
  }
  for (let index = 0; index < apiKey.length; index += 1) {
    const code = apiKey.charCodeAt(index);
    if (code < 33 || code > 126) {
      return false;
    }
  }
  return true;
}

function reportDiagnostic(
  onDiagnostic: StartAgentTracingOptions['onDiagnostic'],
  code: AgentTracingDiagnostic,
): void {
  if (onDiagnostic) {
    try {
      onDiagnostic(code);
    } catch {
      // drop diagnostic failures
    }
  }
}

class AdmissionSpanProcessor implements SpanProcessor {
  private rejected = 0;
  private reportedFirstRejection = false;

  constructor(
    private readonly downstream: SpanProcessor,
    private readonly onDiagnostic: StartAgentTracingOptions['onDiagnostic'],
  ) {}

  rejectedSpanCount(): number {
    return this.rejected;
  }

  private noteRejected(): void {
    this.rejected += 1;
    if (!this.reportedFirstRejection) {
      this.reportedFirstRejection = true;
      reportDiagnostic(this.onDiagnostic, 'agent_tracing_span_rejected');
    }
  }

  onStart(span: Span, parentContext: Context): void {
    this.downstream.onStart(span, parentContext);
  }

  onEnd(span: ReadableSpan): void {
    let admitted: boolean;
    try {
      admitted = isAdmittedSpan(span);
    } catch {
      admitted = false;
    }
    if (!admitted) {
      this.noteRejected();
      return;
    }
    try {
      this.downstream.onEnd(span);
    } catch {
      // exporter or queue failure must not affect callers
    }
  }

  forceFlush(): Promise<void> {
    return this.downstream.forceFlush();
  }

  shutdown(): Promise<void> {
    return this.downstream.shutdown();
  }
}

export function startAgentTracing(
  options: StartAgentTracingOptions,
): AgentTracing | undefined {
  const endpoint = options.endpoint;
  const apiKey = options.apiKey;
  const hasEndpoint = endpoint !== undefined && endpoint.length > 0;
  const hasApiKey = apiKey !== undefined && apiKey.length > 0;

  if (options.deployment !== 'development-poc') {
    return undefined;
  }
  if (!hasEndpoint && !hasApiKey) {
    return undefined;
  }
  if (
    !hasEndpoint ||
    !hasApiKey ||
    !isValidCollectorEndpoint(endpoint) ||
    !isValidApiKey(apiKey)
  ) {
    reportDiagnostic(options.onDiagnostic, 'agent_tracing_config_invalid');
    return undefined;
  }

  const resource = resourceFromAttributes({ ...RESOURCE_ATTRS });
  const exporter = new OTLPTraceExporter({
    url: endpoint,
    timeoutMillis: EXPORT_TIMEOUT_MS,
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
  });
  const batchProcessor = new BatchSpanProcessor(exporter, BATCH_OPTIONS);
  const admissionProcessor = new AdmissionSpanProcessor(
    batchProcessor,
    options.onDiagnostic,
  );
  const provider = new BasicTracerProvider({
    resource,
    sampler: new AlwaysOnSampler(),
    spanProcessors: [admissionProcessor],
  });
  const tracer = provider.getTracer(SCOPE_NAME);

  let stopped: Promise<void> | undefined;
  return {
    tracer,
    rejectedSpanCount() {
      return admissionProcessor.rejectedSpanCount();
    },
    shutdown() {
      stopped ??= provider
        .shutdown()
        .catch(() => {
          reportDiagnostic(
            options.onDiagnostic,
            'agent_tracing_shutdown_failed',
          );
        })
        .then(() => undefined);
      return stopped;
    },
  };
}
