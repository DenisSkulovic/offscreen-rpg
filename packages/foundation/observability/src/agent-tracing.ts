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

export type AgentSpanName =
  | 'story.bind'
  | 'story.generate'
  | 'story.tool'
  | 'story.seal'
  | 'story.close'
  | 'story.publish'
  | 'story.recover'
  | 'story.release'
  | 'story.abandon'
  | 'story.opening'
  | 'story.reconcile';

export interface AgentSpanRecord {
  readonly span: AgentSpanName;
  readonly startedAtMs: number;
  readonly endedAtMs: number;
  readonly outcome: string;
  readonly failed: boolean;
  readonly attemptId?: string | undefined;
  readonly step?: number | undefined;
  readonly try?: number | undefined;
  readonly toolName?: string | undefined;
  readonly holdReason?: string | undefined;
  readonly modelName?: string | undefined;
  readonly transport?: string | undefined;
  readonly dispatch?: string | undefined;
  readonly settlement?: string | undefined;
  readonly inputTokens?: number | undefined;
  readonly outputTokens?: number | undefined;
  readonly costUsd?: string | undefined;
}

export interface AgentTracing {
  readonly tracer: Tracer;
  record(agentRecord: AgentSpanRecord): void;
  rejectedSpanCount(): number;
  shutdown(): Promise<void>;
}

export interface StartAgentTracingOptions {
  readonly deployment: string | undefined;
  readonly endpoint?: string | undefined;
  readonly apiKey?: string | undefined;
  readonly modelNames?: readonly string[] | undefined;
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

const TOOL_NAMES = new Set([
  'read_file',
  'write_file',
  'edit_file',
  'list_files',
  'delete',
  'move_file',
  'list_changes',
  'discard_change',
  'grep',
  'search_documents',
  'document_history',
  'submit_proposal',
  'skill',
  'skill_read',
]);

const TRANSPORT_VALUES = new Set(['scripted', 'live']);

const DISPATCH_VALUES = new Set(['not_sent', 'sent', 'unknown']);

const SETTLEMENT_VALUES = new Set([
  'compatible',
  'held',
  'unresolved',
  'refused',
  'unacknowledged',
]);

const HOLD_REASON_VALUES = new Set([
  'unsettled_attempt',
  'open_incident',
  'finance_not_cleared',
  'unresolved_tool_effect',
]);

const COST_USD_PATTERN = /^(0|[1-9]\d{0,8})(\.\d{1,18})?$/;

const GENERATION_ONLY_ATTRIBUTE_KEYS = new Set([
  'llm.model_name',
  'llm.token_count.prompt',
  'llm.token_count.completion',
  'offscreen.transport',
  'offscreen.dispatch',
  'offscreen.settlement',
  'offscreen.cost_usd',
  'offscreen.coverage',
]);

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
const MAX_MODEL_NAME_BYTES = 256;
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

function isValidListedModelName(
  value: unknown,
  modelNames: readonly string[] = [],
): boolean {
  return (
    typeof value === 'string' &&
    Buffer.byteLength(value) <= MAX_MODEL_NAME_BYTES &&
    modelNames.includes(value)
  );
}

function isValidAttributeValue(
  key: string,
  value: unknown,
  spanName: string,
  modelNames?: readonly string[],
): boolean {
  switch (key) {
    case 'openinference.span.kind':
      return (
        typeof value === 'string' && value === SPAN_KIND_BY_NAME.get(spanName)
      );
    case 'offscreen.attempt_id':
    case 'session.id':
      return isValidAttemptId(value);
    case 'offscreen.step_ordinal':
    case 'offscreen.try':
      return isValidPositiveBoundedInt(value);
    case 'offscreen.outcome':
      return typeof value === 'string' && OUTCOMES.has(value);
    case 'offscreen.coverage':
      return typeof value === 'string' && COVERAGE_VALUES.has(value);
    case 'tool.name':
      return typeof value === 'string' && TOOL_NAMES.has(value);
    case 'offscreen.transport':
      return typeof value === 'string' && TRANSPORT_VALUES.has(value);
    case 'offscreen.dispatch':
      return typeof value === 'string' && DISPATCH_VALUES.has(value);
    case 'offscreen.settlement':
      return typeof value === 'string' && SETTLEMENT_VALUES.has(value);
    case 'offscreen.hold_reason':
      return typeof value === 'string' && HOLD_REASON_VALUES.has(value);
    case 'offscreen.cost_usd':
      return typeof value === 'string' && COST_USD_PATTERN.test(value);
    case 'llm.model_name':
      return isValidListedModelName(value, modelNames);
    case 'llm.token_count.prompt':
    case 'llm.token_count.completion':
      return isValidNonnegativeTokenCount(value);
    default:
      return false;
  }
}

/** `observed` says what was seen of the send, not that the money cleared. */
function coverageOf(dispatch: unknown, settlement: unknown): string {
  const partial =
    dispatch === 'unknown' ||
    settlement === 'unacknowledged' ||
    (dispatch === 'sent' && settlement === undefined);
  return partial ? 'partial' : 'observed';
}

function passesCrossFieldAdmission(
  spanName: string,
  attributes: Readonly<Record<string, unknown>>,
): boolean {
  const attemptId = attributes['offscreen.attempt_id'];
  const sessionId = attributes['session.id'];
  const hasAttempt = attemptId !== undefined;
  const hasSession = sessionId !== undefined;
  if (hasAttempt !== hasSession) {
    return false;
  }
  if (hasAttempt && attemptId !== sessionId) {
    return false;
  }
  if (spanName !== 'story.generate') {
    for (const key of GENERATION_ONLY_ATTRIBUTE_KEYS) {
      if (attributes[key] !== undefined) {
        return false;
      }
    }
  }
  if (
    attributes['offscreen.cost_usd'] !== undefined &&
    attributes['offscreen.settlement'] !== 'compatible'
  ) {
    return false;
  }
  const coverage = attributes['offscreen.coverage'];
  return (
    coverage === undefined ||
    coverage ===
      coverageOf(
        attributes['offscreen.dispatch'],
        attributes['offscreen.settlement'],
      )
  );
}

function attributesFromRecord(
  agentRecord: AgentSpanRecord,
  modelNames?: readonly string[],
): Record<string, string | number> {
  const name = agentRecord.span;
  const openInferenceKind = SPAN_KIND_BY_NAME.get(name);
  const attributes: Record<string, string | number> = {
    'offscreen.outcome': agentRecord.outcome,
  };
  if (openInferenceKind !== undefined) {
    attributes['openinference.span.kind'] = openInferenceKind;
  }

  const setIfValid = (key: string, value: unknown): void => {
    if (value === undefined) {
      return;
    }
    if (isValidAttributeValue(key, value, name, modelNames)) {
      attributes[key] = value as string | number;
    }
  };

  setIfValid('offscreen.attempt_id', agentRecord.attemptId);
  if (
    agentRecord.attemptId !== undefined &&
    attributes['offscreen.attempt_id'] !== undefined
  ) {
    attributes['session.id'] = agentRecord.attemptId;
  }
  setIfValid('offscreen.step_ordinal', agentRecord.step);
  setIfValid('offscreen.try', agentRecord.try);
  setIfValid('tool.name', agentRecord.toolName);
  setIfValid('offscreen.hold_reason', agentRecord.holdReason);

  if (name === 'story.generate') {
    setIfValid('llm.model_name', agentRecord.modelName);
    setIfValid('offscreen.transport', agentRecord.transport);
    setIfValid('offscreen.dispatch', agentRecord.dispatch);
    setIfValid('offscreen.settlement', agentRecord.settlement);
    setIfValid('llm.token_count.prompt', agentRecord.inputTokens);
    setIfValid('llm.token_count.completion', agentRecord.outputTokens);
    if (attributes['offscreen.settlement'] === 'compatible') {
      setIfValid('offscreen.cost_usd', agentRecord.costUsd);
    }
    attributes['offscreen.coverage'] = coverageOf(
      attributes['offscreen.dispatch'],
      attributes['offscreen.settlement'],
    );
  }

  return attributes;
}

function isValidAttributes(
  name: string,
  span: ReadableSpan,
  modelNames?: readonly string[],
): boolean {
  const attributes = span.attributes;
  const keys = Object.keys(attributes);
  if (!keys.includes('openinference.span.kind')) {
    return false;
  }
  for (const key of keys) {
    if (!isValidAttributeValue(key, attributes[key], name, modelNames)) {
      return false;
    }
  }
  return passesCrossFieldAdmission(name, attributes);
}

export function isAdmittedSpan(
  span: ReadableSpan,
  modelNames?: readonly string[],
): boolean {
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
  return isValidAttributes(span.name, span, modelNames);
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

/** The native exporter would add these to every request, whatever the options say. */
function hasAmbientOtelExporterHeaders(): boolean {
  return [
    process.env.OTEL_EXPORTER_OTLP_HEADERS,
    process.env.OTEL_EXPORTER_OTLP_TRACES_HEADERS,
  ].some((headers) => headers?.trim());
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
    private readonly modelNames: readonly string[] | undefined,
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
      admitted = isAdmittedSpan(span, this.modelNames);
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
  if (hasAmbientOtelExporterHeaders()) {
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
    options.modelNames,
  );
  const provider = new BasicTracerProvider({
    resource,
    sampler: new AlwaysOnSampler(),
    spanProcessors: [admissionProcessor],
  });
  const tracer = provider.getTracer(SCOPE_NAME);

  const recordSpan = (agentRecord: AgentSpanRecord): void => {
    try {
      const span = tracer.startSpan(agentRecord.span, {
        root: true,
        startTime: agentRecord.startedAtMs,
      });
      span.setAttributes(attributesFromRecord(agentRecord, options.modelNames));
      if (agentRecord.failed) {
        span.setStatus({ code: SpanStatusCode.ERROR });
      }
      span.end(agentRecord.endedAtMs);
    } catch {
      // recording must not affect callers
    }
  };

  let stopped: Promise<void> | undefined;
  return {
    tracer,
    record: recordSpan,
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
