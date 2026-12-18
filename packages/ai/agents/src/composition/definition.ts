// The Workflow-safe execution definition: the authorized tool descriptors, the terminal and the
// ceilings. Pure data and validation; no Node, I/O or `ai` runtime imports.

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

// The caps a tool definition may carry; the policy statement is in REQUIREMENTS.md. Export it if a
// consumer, such as a client-side check, must apply the same limits.
const DEFINITION_CAPS = Object.freeze({
  tools: 128,
  descriptorBytes: 64 * 1024,
  limitValue: 10_000,
  serializedBytes: 64 * 1024,
});

export type DefinitionRefusal =
  'malformed' | 'oversized' | 'duplicate' | 'invalid-terminal';
export type DefinitionValidation =
  | { ok: true; definition: ExecutionDefinition }
  | { ok: false; code: DefinitionRefusal; detail: string };

const TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
/** Names that would collide with object machinery wherever a tool name becomes a key. */
const UNSAFE_NAMES: ReadonlySet<string> = new Set(['constructor', 'prototype']);
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/;
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;

class Malformed extends Error {
  constructor(
    readonly code: DefinitionRefusal,
    detail: string,
  ) {
    super(detail);
  }
}

const fail = (code: DefinitionRefusal, detail: string): never => {
  throw new Malformed(code, detail);
};

/** A plain object with exactly `keys`. */
function record(
  value: unknown,
  keys: readonly string[],
  where: string,
): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return fail('malformed', where);
  }
  const actual = Object.keys(value);
  if (
    actual.length !== keys.length ||
    !keys.every((key) => Object.hasOwn(value, key))
  ) {
    return fail('malformed', where);
  }
  return Object.fromEntries(Object.entries(value));
}

function toolName(value: unknown, where: string): string {
  const name = text(value, TOOL_NAME_PATTERN, where);
  return UNSAFE_NAMES.has(name) ? fail('malformed', where) : name;
}

function text(value: unknown, pattern: RegExp, where: string): string {
  return typeof value === 'string' && pattern.test(value)
    ? value
    : fail('malformed', where);
}

function count(value: unknown, max: number, where: string): number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= max
    ? value
    : fail('malformed', where);
}

function toolAt(index: number, field?: string): string {
  const path = `tools[${String(index)}]`;
  return field === undefined ? path : `${path}.${field}`;
}

function descriptor(value: unknown, i: number): ToolDescriptor {
  const t = record(
    value,
    ['name', 'version', 'kind', 'digest', 'bytes'],
    toolAt(i),
  );
  if (t.kind !== 'read' && t.kind !== 'write') {
    return fail('malformed', toolAt(i, 'kind'));
  }
  return {
    name: toolName(t.name, toolAt(i, 'name')),
    version: text(t.version, VERSION_PATTERN, toolAt(i, 'version')),
    kind: t.kind,
    digest: text(t.digest, DIGEST_PATTERN, toolAt(i, 'digest')),
    bytes: count(t.bytes, DEFINITION_CAPS.descriptorBytes, toolAt(i, 'bytes')),
  };
}

/** A submission tool must be one of the definition's own write tools. */
function terminalOf(
  value: unknown,
  tools: readonly ToolDescriptor[],
): Terminal {
  if (value === 'text' || value === 'object') {
    return value;
  }
  const name = toolName(
    record(value, ['tool'], 'terminal').tool,
    'terminal.tool',
  );
  if (tools.find((t) => t.name === name)?.kind !== 'write') {
    return fail('invalid-terminal', name);
  }
  return { tool: name };
}

function normalize(value: unknown): ExecutionDefinition {
  const raw = record(value, ['tools', 'terminal', 'limits'], 'definition');
  if (!Array.isArray(raw.tools)) {
    return fail('malformed', 'tools');
  }
  if (raw.tools.length > DEFINITION_CAPS.tools) {
    return fail('oversized', 'tools');
  }
  const tools = raw.tools.map(descriptor);
  const names = new Set<string>();
  for (const t of tools) {
    if (names.has(t.name)) {
      fail('duplicate', `tools:${t.name}`);
    }
    names.add(t.name);
  }
  const limits = record(raw.limits, ['maxSteps', 'maxToolCalls'], 'limits');
  return {
    tools,
    terminal: terminalOf(raw.terminal, tools),
    limits: {
      maxSteps: count(
        limits.maxSteps,
        DEFINITION_CAPS.limitValue,
        'limits.maxSteps',
      ),
      maxToolCalls: count(
        limits.maxToolCalls,
        DEFINITION_CAPS.limitValue,
        'limits.maxToolCalls',
      ),
    },
  };
}

/**
 * Validates untrusted definition data and returns a normalized copy with a fixed key order.
 * Extra or missing keys, duplicate tool names and a terminal that is not a write tool are refused.
 */
export function validateExecutionDefinition(
  value: unknown,
): DefinitionValidation {
  try {
    const definition = normalize(value);
    if (
      new TextEncoder().encode(JSON.stringify(definition)).length >
      DEFINITION_CAPS.serializedBytes
    ) {
      return fail('oversized', 'definition');
    }
    return { ok: true, definition };
  } catch (error) {
    if (error instanceof Malformed) {
      return { ok: false, code: error.code, detail: error.message };
    }
    throw error;
  }
}
