// Node-side assembly (CAP §3): ordinary typed composition of a trusted definition, an admitted task
// and code-owned contributions into a serializable manifest plus process-local bindings.
// Deterministic by declared order; refuses collisions; narrows only. No domain reads, no grants.
import { createHash } from 'node:crypto';
import { tool, type Tool } from 'ai';
import { z } from 'zod';
import {
  createLocalToolInvoker,
  type InvocationContext,
  type InvocationResult,
  type LocalToolBinding,
} from '../tools/local-tool.js';
import { SELECT_TOOL_GROUP } from './discovery.js';
import {
  validateManifest,
  type AgentLimits,
  type AgentManifest,
  type ManifestGroup,
  type ManifestRefusal,
  type ManifestSkill,
  type ManifestTool,
  type VersionRef,
} from './manifest.js';

/** Trusted, code-owned definition. `attachments` is the required ordered list, base first. */
export interface AgentDefinition {
  ref: VersionRef;
  attachments: readonly VersionRef[];
  modelPolicy: VersionRef;
  limits: AgentLimits;
  terminal: 'text' | 'object';
  /** Narrowing allowlist; absent means no narrowing by the definition. */
  allowedTools?: readonly string[];
}

/** The admitting owner's result for this task. Its allowlist can only narrow. */
export interface AdmittedTask {
  taskId: string;
  allowedTools?: readonly string[];
}

export interface ToolContribution {
  binding: LocalToolBinding;
  /** Semantic version of the tool contract; recorded in the manifest. */
  version: string;
}
export interface GroupContribution {
  id: string;
  label: string;
  /** Names of tools of the same contribution. */
  toolNames: readonly string[];
}
export interface SkillContribution {
  id: string;
  version: string;
  digest: string;
}
/** One attachment (the base or an environment). Tools not in any group are always exposed. */
export interface Contribution {
  ref: VersionRef;
  tools: readonly ToolContribution[];
  groups?: readonly GroupContribution[];
  skills?: readonly SkillContribution[];
}

export interface AssembleInput {
  definition: AgentDefinition;
  admittedTask: AdmittedTask;
  contributions: readonly Contribution[];
}

export type AssemblyRefusal =
  | ManifestRefusal
  | 'attachment-mismatch'
  | 'tool-collision'
  | 'reserved-name'
  | 'group-collision'
  | 'group-unknown-tool'
  | 'skill-collision'
  | 'allowlist-unknown-tool';

/** Process-local closures; never serialized and never placed in a Workflow. */
export interface AgentBindings {
  /** Admitted (narrowed) tool names in manifest order. */
  readonly names: readonly string[];
  /** Native schema-only definitions for exactly the given step exposure; throws on an unknown name. */
  toolsFor(exposure: readonly string[]): Record<string, Tool>;
  invoke(name: string, input: unknown, context: InvocationContext): Promise<InvocationResult>;
}

export type AssembleResult =
  | { ok: true; manifest: AgentManifest; bindings: AgentBindings }
  | { ok: false; code: AssemblyRefusal; detail: string };

const encoder = new TextEncoder();
const refuse = (code: AssemblyRefusal, detail: string): AssembleResult => ({ ok: false, code, detail });

/** Canonical model-visible descriptor: what the model can see and what the digest binds. */
function descriptorOf(binding: LocalToolBinding, inputJsonSchema: unknown): string {
  const { description } = binding.definition as { description?: string };
  return JSON.stringify({ name: binding.name, description: description ?? '', inputSchema: inputJsonSchema });
}

function inputJsonSchemaOf(definition: Tool): unknown {
  return z.toJSONSchema((definition as unknown as { inputSchema: z.ZodType }).inputSchema);
}

function describeTool(contribution: Contribution, entry: ToolContribution): ManifestTool {
  const descriptor = descriptorOf(entry.binding, inputJsonSchemaOf(entry.binding.definition));
  const digest = createHash('sha256')
    .update(JSON.stringify({ version: entry.version, kind: entry.binding.kind, descriptor }))
    .digest('hex');
  return {
    name: entry.binding.name,
    version: entry.version,
    kind: entry.binding.kind,
    attachment: contribution.ref.id,
    digest,
    bytes: encoder.encode(descriptor).length,
  };
}

/** Schema-only selector; its closed enum is derived from the admitted group ids. */
function createSelector(groupIds: readonly string[]): { definition: Tool; bytes: number } {
  const inputSchema = z.strictObject({ groupId: z.enum(groupIds as [string, ...string[]]) });
  const description = 'Load one admitted tool group for the next step.';
  const definition = tool({ description, inputSchema } as never) as unknown as Tool;
  const bytes = encoder.encode(
    JSON.stringify({ name: SELECT_TOOL_GROUP, description, inputSchema: z.toJSONSchema(inputSchema) }),
  ).length;
  return { definition, bytes };
}

export function assembleAgent(input: AssembleInput): AssembleResult {
  const { definition, admittedTask, contributions } = input;

  // 1. The contributions must be exactly the definition's required attachments, in declared order.
  const sameRefs =
    contributions.length === definition.attachments.length &&
    contributions.every(
      (c, i) => c.ref.id === definition.attachments[i]?.id && c.ref.version === definition.attachments[i]?.version,
    );
  if (!sameRefs) return refuse('attachment-mismatch', 'contributions differ from definition attachments');

  // 2. Collect in declared order. A name or id seen twice is a collision, never last-writer-wins.
  const bindingByName = new Map<string, LocalToolBinding>();
  const tools: ManifestTool[] = [];
  const groups: ManifestGroup[] = [];
  const skills: ManifestSkill[] = [];
  const owner = new Map<string, string>();
  for (const contribution of contributions) {
    for (const entry of contribution.tools) {
      const { name } = entry.binding;
      if (name === SELECT_TOOL_GROUP) return refuse('reserved-name', name);
      if (owner.has(name)) return refuse('tool-collision', `${name}: ${owner.get(name)} and ${contribution.ref.id}`);
      owner.set(name, contribution.ref.id);
      bindingByName.set(name, entry.binding);
      tools.push(describeTool(contribution, entry));
    }
    for (const group of contribution.groups ?? []) {
      if (groups.some((existing) => existing.id === group.id)) return refuse('group-collision', group.id);
      const own = group.toolNames.find((name) => owner.get(name) !== contribution.ref.id);
      if (own !== undefined) return refuse('group-unknown-tool', `${group.id}:${own}`);
      groups.push({ id: group.id, label: group.label, attachment: contribution.ref.id, toolNames: [...group.toolNames] });
    }
    for (const skill of contribution.skills ?? []) {
      if (skills.some((existing) => existing.id === skill.id)) return refuse('skill-collision', skill.id);
      skills.push({ ...skill, attachment: contribution.ref.id });
    }
  }

  // 3. Narrow by every allowlist. An allowlist can drop tools but never add or invent one.
  let allowed: ReadonlySet<string> = new Set(tools.map((t) => t.name));
  for (const allowlist of [definition.allowedTools, admittedTask.allowedTools]) {
    if (allowlist === undefined) continue;
    const unknown = allowlist.find((name) => !owner.has(name));
    if (unknown !== undefined) return refuse('allowlist-unknown-tool', unknown);
    allowed = new Set(allowlist.filter((name) => allowed.has(name)));
  }
  const narrowedTools = tools.filter((t) => allowed.has(t.name));
  const narrowedGroups = groups
    .map((g) => ({ ...g, toolNames: g.toolNames.filter((name) => allowed.has(name)) }))
    .filter((g) => g.toolNames.length > 0);

  // 4. Build the serializable manifest and check it structurally, including the exposure budgets.
  const selector = narrowedGroups.length > 0 ? createSelector(narrowedGroups.map((g) => g.id)) : undefined;
  const validated = validateManifest({
    format: 'agent-manifest-v1',
    definition: definition.ref,
    attachments: definition.attachments,
    tools: narrowedTools,
    groups: narrowedGroups,
    skills,
    selector: selector === undefined ? null : { name: SELECT_TOOL_GROUP, bytes: selector.bytes },
    modelPolicy: definition.modelPolicy,
    limits: definition.limits,
    terminal: definition.terminal,
  });
  if (!validated.ok) return refuse(validated.code, validated.detail);

  // 5. Process-local bindings for exactly the admitted tools.
  const admitted = narrowedTools.map((t) => bindingByName.get(t.name) as LocalToolBinding);
  const invoker = createLocalToolInvoker(admitted);
  const bindings: AgentBindings = Object.freeze({
    names: narrowedTools.map((t) => t.name),
    toolsFor(exposure: readonly string[]): Record<string, Tool> {
      return Object.fromEntries(
        exposure.map((name) => {
          const definitionOf = name === SELECT_TOOL_GROUP ? selector?.definition : invoker.definitions[name];
          if (definitionOf === undefined) throw new Error(`tool is not admitted: ${name}`);
          return [name, definitionOf];
        }),
      );
    },
    invoke: (name: string, rawInput: unknown, context: InvocationContext) => invoker.invoke(name, rawInput, context),
  });
  return { ok: true, manifest: validated.manifest, bindings };
}
