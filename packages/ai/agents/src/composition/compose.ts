// Node-side composition: code-owned tool bindings, a terminal and ceilings become the
// Workflow-safe execution definition plus process-local bindings. Deterministic by declared
// order; refuses a duplicate tool name; narrowing only removes tools. No domain reads, no grants.
import { createHash } from 'node:crypto';
import type { Tool } from 'ai';
import { z } from 'zod';
import type {
  InvocationContext,
  InvocationResult,
  LocalToolBinding,
} from '../tools/invocation.js';
import {
  validateExecutionDefinition,
  type AgentLimits,
  type DefinitionRefusal,
  type ExecutionDefinition,
  type Terminal,
  type ToolDescriptor,
} from './definition.js';

export interface VersionedTool {
  binding: LocalToolBinding;
  /** Semantic version of the tool contract. */
  version: string;
}

export interface ComposeInput {
  tools: readonly VersionedTool[];
  terminal: Terminal;
  limits: AgentLimits;
  /** Narrowing allowlist; absent means every tool. It can remove tools, never add one. */
  allowedTools?: readonly string[];
}

export type CompositionRefusal =
  DefinitionRefusal | 'tool-collision' | 'allowlist-unknown-tool';

/** Process-local closures; never serialized and never placed in a Workflow. */
export interface AgentBindings {
  /** Admitted (narrowed) tool names in definition order. */
  readonly names: readonly string[];
  /** Native schema-only definitions for exactly the given step exposure; throws on an unknown name. */
  toolsFor(exposure: readonly string[]): Record<string, Tool>;
  invoke(
    name: string,
    input: unknown,
    context: InvocationContext,
  ): Promise<InvocationResult>;
}

export type CompositionResult =
  | { ok: true; definition: ExecutionDefinition; bindings: AgentBindings }
  | { ok: false; code: CompositionRefusal; detail: string };

const encoder = new TextEncoder();

/** The descriptor of one tool: what the model can see, its contract version and kind. */
function describeTool({ binding, version }: VersionedTool): ToolDescriptor {
  const { description, inputSchema } = binding.definition as {
    description?: string;
    inputSchema: z.ZodType;
  };
  const descriptor = JSON.stringify({
    name: binding.name,
    description: description ?? '',
    inputSchema: z.toJSONSchema(inputSchema),
  });
  return {
    name: binding.name,
    version,
    kind: binding.kind,
    digest: createHash('sha256')
      .update(JSON.stringify({ version, kind: binding.kind, descriptor }))
      .digest('hex'),
    bytes: encoder.encode(descriptor).length,
  };
}

export function composeAgent(input: ComposeInput): CompositionResult {
  const byName = new Map<string, VersionedTool>();
  for (const entry of input.tools) {
    if (byName.has(entry.binding.name)) {
      return {
        ok: false,
        code: 'tool-collision',
        detail: entry.binding.name,
      };
    }
    byName.set(entry.binding.name, entry);
  }
  const unknown = input.allowedTools?.find((name) => !byName.has(name));
  if (unknown !== undefined) {
    return { ok: false, code: 'allowlist-unknown-tool', detail: unknown };
  }
  const allowed = new Set(input.allowedTools ?? byName.keys());
  const admitted = input.tools.filter((t) => allowed.has(t.binding.name));

  const validated = validateExecutionDefinition({
    tools: admitted.map(describeTool),
    terminal: input.terminal,
    limits: input.limits,
  });
  if (!validated.ok) {
    return validated;
  }

  // A Map, not an object, so an inherited name such as `constructor` is never a tool.
  const bound = new Map(admitted.map((t) => [t.binding.name, t.binding]));
  const bindings: AgentBindings = Object.freeze({
    names: [...bound.keys()],
    toolsFor(exposure: readonly string[]): Record<string, Tool> {
      return Object.fromEntries(
        exposure.map((name) => {
          const binding = bound.get(name);
          if (binding === undefined) {
            throw new Error(`tool is not admitted: ${name}`);
          }
          return [name, binding.definition];
        }),
      );
    },
    async invoke(
      name: string,
      input: unknown,
      context: InvocationContext,
    ): Promise<InvocationResult> {
      const binding = bound.get(name);
      return binding === undefined
        ? {
            outcome: { kind: 'recoverable', code: 'unknown-tool' },
            disposition: { kind: 'known-no-effect' },
          }
        : binding.invoke(input, context);
    },
  });
  return { ok: true, definition: validated.definition, bindings };
}
