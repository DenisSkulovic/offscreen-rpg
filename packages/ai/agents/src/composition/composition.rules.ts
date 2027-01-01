// What a composed agent holds (AGT-39, AGT-41): code-owned bindings and a terminal become the
// Workflow-safe execution definition and the tools by name. No domain reads, no grants.
import type { LocalToolBinding } from '../tools/invocation.types.js';
import type { ComposeInput, CompositionResult } from './composition.types.js';
import { validateExecutionDefinition } from '../definition/definition.rules.js';
import type { ExecutionDefinition } from '../definition/definition.types.js';
import { toToolDescriptor } from './tool-descriptor.mapper.js';

type Selection =
  | { ok: true; tools: readonly LocalToolBinding[] }
  | Extract<CompositionResult, { ok: false }>;

/** Deterministic by declared order; refuses a duplicate tool name; narrowing only removes tools. */
function selectTools({ tools, allowedTools }: ComposeInput): Selection {
  const byName = new Map<string, LocalToolBinding>();
  for (const tool of tools) {
    if (byName.has(tool.name)) {
      return { ok: false, code: 'tool-collision', detail: tool.name };
    }
    byName.set(tool.name, tool);
  }
  const unknown = allowedTools?.find((name) => !byName.has(name));
  if (unknown !== undefined) {
    return { ok: false, code: 'allowlist-unknown-tool', detail: unknown };
  }
  const allowed = new Set(allowedTools ?? byName.keys());
  return { ok: true, tools: tools.filter((t) => allowed.has(t.name)) };
}

export function composeDefinition(input: ComposeInput):
  | {
      ok: true;
      definition: ExecutionDefinition;
      bound: ReadonlyMap<string, LocalToolBinding>;
    }
  | Extract<CompositionResult, { ok: false }> {
  const selected = selectTools(input);
  if (!selected.ok) {
    return selected;
  }
  const validated = validateExecutionDefinition({
    tools: selected.tools.map(toToolDescriptor),
    terminal: input.terminal,
  });
  if (!validated.ok) {
    return validated;
  }
  return {
    ok: true,
    definition: validated.definition,
    bound: new Map(selected.tools.map((t) => [t.name, t])),
  };
}
