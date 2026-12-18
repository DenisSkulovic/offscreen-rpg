// Mastra Workspace file and skill tools bound as ordinary LocalToolBindings at one pinned version
// (AGT-58 to AGT-66). Mastra's own input schema runs (native defaults apply), the raw and effective
// inputs are kept as custody, and the shared settlement in invocation.ts owns cancellation, the
// effect-fact sink and classification.
import { createHash } from 'node:crypto';
import type { AnyWorkspace } from '@mastra/core/workspace';
import type { z } from 'zod';
import { createSkillTools, createWorkspaceTools } from '@mastra/core/workspace';
import {
  byteLength,
  issuesDetail,
  LocalToolRefusal,
  prevalidateRaw,
  recoverable,
  settleInvocation,
  type InvocationContext,
  type InvocationCustody,
  type InvocationResult,
  type LocalToolBinding,
  type ObserveEffect,
} from './invocation.js';
import { canonicalJson, jsonCopyOf } from '../canonical-json.js';
import {
  FILE_TOOLS,
  isPinnedWorkspace,
  ProviderCalls,
  type RefusalOf,
  filesystemOf,
  type WorkspaceFileToolName,
} from './mastra-provider.js';

/** The exact pinned tool version; part of the effect-intent digest. */
export const MASTRA_TOOL_VERSION = '@mastra/core@1.82.0';

const DEFAULT_MAX_INPUT_BYTES = 1024;
const DEFAULT_MAX_OUTPUT_BYTES = 64 * 1024;

export interface WorkspaceToolPolicy {
  maxInputBytes?: number;
  maxOutputBytes?: number;
}

type ReadTracker = NonNullable<
  NonNullable<Parameters<typeof createWorkspaceTools>[1]>['readTracker']
>;

export interface WorkspaceToolOptions {
  readTracker: ReadTracker;
  /** Per-invocation workspace; `observe` reports the provider's effect facts for this call. */
  resolveWorkspace: (call: {
    effectKey: string;
    toolName: string;
    intentSha256: string;
    observe: ObserveEffect;
  }) => AnyWorkspace | Promise<AnyWorkspace>;
  tools?: Partial<Record<WorkspaceFileToolName, WorkspaceToolPolicy>>;
  refusalOf?: RefusalOf;
}

interface MastraTool {
  description?: string;
  inputSchema: z.ZodObject;
  execute(input: unknown, context: unknown): Promise<unknown>;
}

/** Mastra's published tool types disagree with each other, so the shape this binding relies on is checked. */
function isMastraTool(value: unknown): value is MastraTool {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const schema: unknown = Reflect.get(value, 'inputSchema');
  return (
    typeof schema === 'object' &&
    schema !== null &&
    typeof Reflect.get(schema, 'shape') === 'object' &&
    typeof Reflect.get(schema, 'safeParse') === 'function' &&
    typeof Reflect.get(value, 'execute') === 'function'
  );
}

const isFileToolName = (name: string): name is WorkspaceFileToolName =>
  Object.hasOwn(FILE_TOOLS, name);

const sha256 = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

interface BindingSpec {
  name: string;
  kind: 'read' | 'write';
  tool: MastraTool;
  maxInputBytes: number;
  maxOutputBytes: number;
  refusalOf?: RefusalOf | undefined;
  /** The per-call workspace of a file tool, tracked by `calls`; absent for tools that use no workspace. */
  workspaceFor?: (
    call: { effectKey: string; intentSha256: string; observe: ObserveEffect },
    calls: ProviderCalls,
  ) => Promise<AnyWorkspace>;
}

type Checked = Readonly<{
  effective: unknown;
  intentSha256: string;
  custody: (effective: unknown) => InvocationCustody;
}>;

/** The checked input of one call with its custody, or the refusal that ends it before the provider (AGT-61, AGT-62). */
function checkInput(
  spec: BindingSpec,
  raw: unknown,
  context: InvocationContext,
): Checked | InvocationResult {
  const refused = prevalidateRaw(raw, spec.maxInputBytes, context.signal);
  if (refused !== undefined) {
    return refused;
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return recoverable('invalid-input', 'not-object');
  }
  const rawInputSha256 = sha256(canonicalJson(raw));
  const intentSha256 = sha256(
    canonicalJson({ tool: spec.name, toolVersion: MASTRA_TOOL_VERSION, raw }),
  );
  const custody = (effectiveInput: unknown): InvocationCustody => ({
    rawInputSha256,
    effectiveInput,
    toolVersion: MASTRA_TOOL_VERSION,
    intentSha256,
  });
  const shape = spec.tool.inputSchema.shape;
  const parsed = Object.keys(raw).every((key) => Object.hasOwn(shape, key))
    ? spec.tool.inputSchema.safeParse(raw)
    : undefined;
  if (parsed?.success !== true) {
    const detail =
      parsed === undefined ? 'unknown-key' : issuesDetail(parsed.error.issues);
    return { ...recoverable('invalid-input', detail), custody: custody(null) };
  }
  return { effective: parsed.data, intentSha256, custody };
}

/** Runs Mastra over the tracked workspace; a refusal it met replaces its result (AGT-63 to AGT-65). */
async function runMastra(
  spec: BindingSpec,
  { effective, intentSha256 }: Checked,
  context: InvocationContext,
  observe: ObserveEffect,
): Promise<unknown> {
  const calls = new ProviderCalls(spec.refusalOf);
  try {
    const workspace = await spec.workspaceFor?.(
      { effectKey: context.effectKey, intentSha256, observe },
      calls,
    );
    let value: unknown;
    try {
      value = await spec.tool.execute(effective, {
        workspace,
        abortSignal: context.signal,
      });
    } catch (error) {
      throw calls.refusal(spec.kind, calls.classify(error)) ?? error;
    }
    // Mastra's tree and search tools swallow provider errors and answer with what is left.
    const swallowed = calls.refusal(spec.kind, undefined);
    if (swallowed !== undefined) {
      throw swallowed;
    }
    return value;
  } finally {
    // No fact and no mutating filesystem call entered: nothing can have committed.
    if (!calls.enteredMutation) {
      observe({ kind: 'known-no-effect' });
    }
  }
}

function bindMastraTool(spec: BindingSpec): LocalToolBinding {
  const definition: LocalToolBinding['definition'] = Object.freeze({
    description: spec.tool.description ?? '',
    inputSchema: spec.tool.inputSchema,
  });
  const project = (value: unknown) => {
    try {
      const output = jsonCopyOf(value);
      return output !== undefined && byteLength(value) <= spec.maxOutputBytes
        ? { ok: true as const, output }
        : { ok: false as const };
    } catch {
      return { ok: false as const };
    }
  };

  async function invoke(
    raw: unknown,
    context: InvocationContext,
  ): Promise<InvocationResult> {
    const checked = checkInput(spec, raw, context);
    if ('outcome' in checked) {
      return checked;
    }
    const result = await settleInvocation({
      isWrite: spec.kind === 'write',
      signal: context.signal,
      effectKey: context.effectKey,
      run: (observe) => runMastra(spec, checked, context, observe),
      project,
    });
    return { ...result, custody: checked.custody(checked.effective) };
  }

  return Object.freeze({
    name: spec.name,
    kind: spec.kind,
    definition,
    invoke,
  });
}

/** The six Mastra file tools under plain names (read_file, write_file, edit_file, list_files, delete, grep). */
export async function workspaceToolBindings(
  baseWorkspace: AnyWorkspace,
  options: WorkspaceToolOptions,
): Promise<LocalToolBinding[]> {
  if (filesystemOf(baseWorkspace) === undefined) {
    throw new Error(
      'workspace must have a static filesystem so writes can be tracked',
    );
  }
  if (!isPinnedWorkspace(baseWorkspace)) {
    throw new Error(
      'workspace tools configuration must be WORKSPACE_TOOLS_CONFIG',
    );
  }
  // Mastra types createWorkspaceTools for a workspace without mounts, though its own
  // `AnyWorkspace` names every workspace; the function accepts all of them at run time.
  const createTools: (
    workspace: AnyWorkspace,
    configContext: Parameters<typeof createWorkspaceTools>[1],
  ) => Promise<Record<string, unknown>> = createWorkspaceTools;
  // Mastra types the created tools as `any`; each is checked before it is bound.
  const created = await createTools(baseWorkspace, {
    workspace: baseWorkspace,
    readTracker: options.readTracker,
  });
  return Object.keys(FILE_TOOLS)
    .filter(isFileToolName)
    .map((name) => {
      const mastra = created[name];
      if (!isMastraTool(mastra)) {
        throw new Error(`Mastra workspace tool unavailable: ${name}`);
      }
      const policy = options.tools?.[name];
      return bindMastraTool({
        name,
        kind: FILE_TOOLS[name].kind,
        tool: mastra,
        maxInputBytes: policy?.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES,
        maxOutputBytes: policy?.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
        refusalOf: options.refusalOf,
        workspaceFor: async (call, calls) => {
          const workspace = await options.resolveWorkspace({
            ...call,
            toolName: name,
          });
          if (!isPinnedWorkspace(workspace)) {
            throw new LocalToolRefusal('failed', 'workspace-config-mismatch');
          }
          return calls.track(workspace);
        },
      });
    });
}

/** `skill` and `skill_read` over the workspace's pinned skills; `skill_search` is not offered. */
export function skillToolBindings(
  workspace: AnyWorkspace,
  policy: WorkspaceToolPolicy = {},
): LocalToolBinding[] {
  if (workspace.skills === undefined) {
    throw new Error('workspace has no skills');
  }
  const created = createSkillTools(workspace.skills);
  return (['skill', 'skill_read'] as const).map((name) => {
    const tool: unknown = created[name];
    if (!isMastraTool(tool)) {
      throw new Error(`Mastra skill tool unavailable: ${name}`);
    }
    return bindMastraTool({
      name,
      kind: 'read',
      tool,
      maxInputBytes: policy.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES,
      maxOutputBytes: policy.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
    });
  });
}
