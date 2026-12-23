// The Workflow-safe execution definition: the authorized tool descriptors, the terminal and the
// ceilings. Pure data.

export type AgentLimits = Readonly<{ maxSteps: number; maxToolCalls: number }>;

export type Terminal = 'text' | 'object' | Readonly<{ tool: string }>;

/** One authorized tool as the model sees it, identified by the digest of its native descriptor. */
export type ToolDescriptor = Readonly<{
  name: string;
  /** Semantic version of the tool contract. */
  version: string;
  kind: 'read' | 'write';
  /** SHA-256 of the version, kind and model-visible descriptor (name, description, input schema). */
  digest: string;
  /** UTF-8 bytes of the model-visible descriptor. */
  bytes: number;
}>;

export type ExecutionDefinition = Readonly<{
  tools: readonly ToolDescriptor[];
  terminal: Terminal;
  limits: AgentLimits;
}>;

export type DefinitionRefusal =
  'malformed' | 'oversized' | 'duplicate' | 'invalid-terminal';
export type DefinitionValidation =
  | { ok: true; definition: ExecutionDefinition }
  | { ok: false; code: DefinitionRefusal; detail: string };
