// Workflow-safe exposure staging (CAP §4). Pure: no Node, no runtime imports. Manifest types only.
// `select_tool_group_v1` is one implementation of a generic exposure-selection control operation:
// a selection is staged here and takes effect only at the NEXT step, replacing the previous group.
import type { AgentManifest } from './manifest.js';

export const SELECT_TOOL_GROUP = 'select_tool_group_v1';

export const DISCOVERY_LIMITS = Object.freeze({
  maxVisibleDescriptors: 16,
  maxDescriptorBytes: 16 * 1024,
  maxSelectionsPerStep: 1,
  maxSelectionsPerTurn: 2,
});

/** The only mutable discovery fact: the staged group (null = none) and selections used this turn. */
export type DiscoveryState = Readonly<{ group: string | null; selections: number }>;
export const INITIAL_DISCOVERY: DiscoveryState = Object.freeze({ group: null, selections: 0 });

export type ExposureRefusal = 'unknown-group' | 'too-many-descriptors' | 'descriptors-too-large';
export type ExposurePlan =
  | { ok: true; names: readonly string[]; descriptorBytes: number }
  | { ok: false; code: ExposureRefusal; detail?: string };

/**
 * The tool names visible to the model for one step: ungrouped (base) tools in manifest order, the
 * singleton selector when groups exist, then the staged group's tools. Never an implicit all-tools
 * fallback; an over-budget exposure is refused, not truncated.
 */
export function planExposure(manifest: AgentManifest, state: DiscoveryState): ExposurePlan {
  const grouped = new Set(manifest.groups.flatMap((group) => group.toolNames));
  const names = manifest.tools.filter((tool) => !grouped.has(tool.name)).map((tool) => tool.name);
  if (manifest.selector !== null) names.push(manifest.selector.name);
  if (state.group !== null) {
    const group = manifest.groups.find((candidate) => candidate.id === state.group);
    if (group === undefined) return { ok: false, code: 'unknown-group', detail: state.group };
    names.push(...group.toolNames);
  }

  const bytesOf = new Map<string, number>(manifest.tools.map((tool) => [tool.name, tool.bytes]));
  if (manifest.selector !== null) bytesOf.set(manifest.selector.name, manifest.selector.bytes);
  const descriptorBytes = names.reduce((sum, name) => sum + (bytesOf.get(name) ?? 0), 0);

  if (names.length > DISCOVERY_LIMITS.maxVisibleDescriptors) {
    return { ok: false, code: 'too-many-descriptors', detail: String(names.length) };
  }
  if (descriptorBytes > DISCOVERY_LIMITS.maxDescriptorBytes) {
    return { ok: false, code: 'descriptors-too-large', detail: String(descriptorBytes) };
  }
  return { ok: true, names, descriptorBytes };
}

export type ProposedCall = Readonly<{ toolCallId: string; toolName: string; input: unknown }>;
export type StagingRefusal =
  | ExposureRefusal
  | 'hidden-call'
  | 'multiple-selections'
  | 'selection-limit'
  | 'invalid-selection'
  | 'already-selected';
export type StagingResult =
  | { ok: true; state: DiscoveryState; selected: string | null }
  | { ok: false; code: StagingRefusal; toolCallId?: string };

/**
 * Reviews one response's proposed calls against the exposure that was visible for that step.
 * A call outside the exposure (a forged or newly requested hidden tool) refuses the WHOLE batch.
 * A valid selection is staged into the returned state; it is never applied to the current step.
 */
export function stageSelection(
  manifest: AgentManifest,
  state: DiscoveryState,
  calls: readonly ProposedCall[],
): StagingResult {
  // 1. Every call must name a tool that was visible this step.
  const plan = planExposure(manifest, state);
  if (!plan.ok) return { ok: false, code: plan.code };
  const visible = new Set(plan.names);
  for (const call of calls) {
    if (!visible.has(call.toolName)) return { ok: false, code: 'hidden-call', toolCallId: call.toolCallId };
  }

  // 2. At most one selection per step and two per turn.
  const selections = calls.filter((call) => call.toolName === SELECT_TOOL_GROUP);
  const [selection] = selections;
  if (selection === undefined) return { ok: true, state, selected: null };
  if (selections.length > DISCOVERY_LIMITS.maxSelectionsPerStep) {
    return { ok: false, code: 'multiple-selections', toolCallId: selection.toolCallId };
  }
  if (state.selections >= DISCOVERY_LIMITS.maxSelectionsPerTurn) {
    return { ok: false, code: 'selection-limit', toolCallId: selection.toolCallId };
  }

  // 3. The choice is a closed enum of admitted group ids; anything else is refused.
  const groupId = readGroupId(selection.input);
  if (groupId === undefined || !manifest.groups.some((group) => group.id === groupId)) {
    return { ok: false, code: 'invalid-selection', toolCallId: selection.toolCallId };
  }
  if (groupId === state.group) return { ok: false, code: 'already-selected', toolCallId: selection.toolCallId };

  return { ok: true, state: { group: groupId, selections: state.selections + 1 }, selected: groupId };
}

function readGroupId(input: unknown): string | undefined {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const keys = Object.keys(input);
  const value = (input as Record<string, unknown>)['groupId'];
  return keys.length === 1 && typeof value === 'string' ? value : undefined;
}
