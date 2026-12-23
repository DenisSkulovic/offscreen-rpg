// What a composed agent holds (AGT-39, AGT-41): code-owned bindings, a terminal and ceilings become
// the Workflow-safe execution definition and the tools by name. No domain reads, no grants.
import type { LocalToolBinding } from '../tools/invocation.types.js';
import type {
  ComposeInput,
  CompositionResult,
  VersionedTool,
} from './composition.types.js';
import { validateExecutionDefinition } from '../definition/definition.rules.js';
import type { ExecutionDefinition } from '../definition/definition.types.js';
import { toToolDescriptor } from './tool-descriptor.mapper.js';

type Selection =
  | { ok: true; tools: readonly VersionedTool[] }
  | Extract<CompositionResult, { ok: false }>;

/** Deterministic by declared order; refuses a duplicate tool name; narrowing only removes tools. */
function selectTools({ tools, allowedTools }: ComposeInput): Selection {
  const byName = new Map<string, VersionedTool>();
  for (const entry of tools) {
    if (byName.has(entry.binding.name)) {
      return { ok: false, code: 'tool-collision', detail: entry.binding.name };
    }
    byName.set(entry.binding.name, entry);
  }
  const unknown = allowedTools?.find((name) => !byName.has(name));
  if (unknown !== undefined) {
    return { ok: false, code: 'allowlist-unknown-tool', detail: unknown };
  }
  const allowed = new Set(allowedTools ?? byName.keys());
  return { ok: true, tools: tools.filter((t) => allowed.has(t.binding.name)) };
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
    limits: input.limits,
  });
  if (!validated.ok) {
    return validated;
  }
  return {
    ok: true,
    definition: validated.definition,
    bound: new Map(selected.tools.map((t) => [t.binding.name, t.binding])),
  };
}
