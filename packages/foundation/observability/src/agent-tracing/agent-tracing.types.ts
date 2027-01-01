export type AgentTracingDiagnostic =
  | 'agent_tracing_config_invalid'
  | 'agent_tracing_span_rejected'
  | 'agent_tracing_shutdown_failed';

/** The value an attribute may take. There is no free-text rule. */
export type AttributeRule =
  | { readonly type: 'enum'; readonly values: readonly string[] }
  | { readonly type: 'integer'; readonly min: number; readonly max: number }
  | { readonly type: 'uuid' }
  | { readonly type: 'decimal' }
  | { readonly type: 'sha256' };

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
  /** Spans of the same trace under this record's span, without children of their own. */
  readonly children?: readonly (Omit<MetadataRecord, 'children'> & {
    readonly children?: never;
  })[];
}

export interface AgentTracing {
  readonly record: (record: MetadataRecord) => void;
  readonly shutdown: () => Promise<void>;
}

export interface StartAgentTracingOptions {
  readonly endpoint?: string | undefined;
  readonly apiKey?: string | undefined;
  readonly serviceName: string;
  readonly projectName: string;
  readonly vocabulary: TraceVocabulary;
  readonly onDiagnostic?: ((code: AgentTracingDiagnostic) => void) | undefined;
}
