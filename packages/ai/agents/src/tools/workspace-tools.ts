// Mastra Workspace file and skill tools bound as ordinary LocalToolBindings at one pinned version.
// Mastra's own input schema runs (native defaults apply), the raw and effective inputs are kept as custody,
// and the shared prevalidate/settle primitives from local-tool.ts own cancellation, the effect-fact sink and projection.
import { createHash } from 'node:crypto';
import { tool, type JSONValue, type Tool } from 'ai';
import {
  createSkillTools,
  createWorkspaceTools,
  WORKSPACE_TOOLS,
} from '@mastra/core/workspace';
import type { Workspace, WorkspaceToolsConfig } from '@mastra/core/workspace';
import {
  LocalToolRefusal,
  prevalidateRaw,
  settleInvocation,
  type InvocationContext,
  type InvocationCustody,
  type InvocationResult,
  type LocalToolBinding,
  type ObserveEffect,
} from './local-tool.js';

/** The exact pinned tool version; part of the effect-intent digest. */
export const MASTRA_TOOL_VERSION = '@mastra/core@1.82.0';

const DEFAULT_MAX_INPUT_BYTES = 1024;
const DEFAULT_MAX_OUTPUT_BYTES = 64 * 1024;
const encoder = new TextEncoder();

const FILE_TOOLS = {
  read_file: { mastra: WORKSPACE_TOOLS.FILESYSTEM.READ_FILE, kind: 'read' },
  write_file: { mastra: WORKSPACE_TOOLS.FILESYSTEM.WRITE_FILE, kind: 'write' },
  edit_file: { mastra: WORKSPACE_TOOLS.FILESYSTEM.EDIT_FILE, kind: 'write' },
  list_files: { mastra: WORKSPACE_TOOLS.FILESYSTEM.LIST_FILES, kind: 'read' },
  delete: { mastra: WORKSPACE_TOOLS.FILESYSTEM.DELETE, kind: 'write' },
  grep: { mastra: WORKSPACE_TOOLS.FILESYSTEM.GREP, kind: 'read' },
} as const;
export type WorkspaceFileToolName = keyof typeof FILE_TOOLS;

export interface WorkspaceToolPolicy {
  maxInputBytes?: number;
  maxOutputBytes?: number;
}

type ReadTracker = NonNullable<
  NonNullable<Parameters<typeof createWorkspaceTools>[1]>['readTracker']
>;

/** The host's classification of its own provider errors; undefined means the error is not a refusal. */
type RefusalOf = (error: unknown) => LocalToolRefusal | undefined;

export interface WorkspaceToolOptions {
  readTracker: ReadTracker;
  /** Per-invocation workspace; `observe` reports the provider's effect facts for this call. */
  resolveWorkspace: (call: {
    effectKey: string;
    toolName: string;
    intentSha256: string;
    observe: ObserveEffect;
  }) => Workspace | Promise<Workspace>;
  tools?: Partial<Record<WorkspaceFileToolName, WorkspaceToolPolicy>>;
  refusalOf?: RefusalOf;
}

interface MastraTool {
  description?: string;
  inputSchema: {
    shape: Record<string, unknown>;
    safeParse(input: unknown):
      | { success: true; data: unknown }
      | {
          success: false;
          error: { issues: { path: PropertyKey[]; code: string }[] };
        };
  };
  execute(input: unknown, context: unknown): Promise<unknown>;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      );
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
const sha256 = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

/** Mastra's own refusal errors by class name; the name survives a second copy of `@mastra/core` where `instanceof` would not. */
const MASTRA_REFUSALS: Record<string, string> = {
  FileNotFoundError: 'file-not-found',
  DirectoryNotFoundError: 'directory-not-found',
  FileExistsError: 'file-exists',
  IsDirectoryError: 'is-directory',
  NotDirectoryError: 'not-directory',
  DirectoryNotEmptyError: 'directory-not-empty',
  FileReadRequiredError: 'read-required',
  StaleFileError: 'stale-file',
  WorkspaceReadOnlyError: 'read-only',
};

/**
 * The refusal for one of Mastra's own errors, matched by class name: `PermissionError` is never `denied`.
 * A host error that only inherits Mastra's `FilesystemError` (and its name) is not Mastra's own.
 */
function mastraRefusal(error: unknown): LocalToolRefusal | undefined {
  const name = (error as { name?: unknown } | null)?.name;
  if (name === 'PermissionError') {
    return new LocalToolRefusal('failed', 'permission-error');
  }
  const code = typeof name === 'string' ? MASTRA_REFUSALS[name] : undefined;
  return code === undefined
    ? undefined
    : new LocalToolRefusal('recoverable', code);
}

/**
 * The code-owned Mastra tool configuration. Consumers pass it as `tools` when constructing the `Workspace`
 * (the base one and every per-invocation one); the bindings refuse any workspace whose configuration differs.
 * Everything not listed (apply_patch, search, mkdir, file_stat, ast_edit, sandbox, ...) stays off.
 */
export const WORKSPACE_TOOLS_CONFIG = Object.freeze({
  enabled: false,
  ...Object.fromEntries(
    Object.entries(FILE_TOOLS).map(([name, spec]) => [
      spec.mastra,
      Object.freeze({
        enabled: true,
        name,
        ...(spec.mastra === WORKSPACE_TOOLS.FILESYSTEM.WRITE_FILE ||
        spec.mastra === WORKSPACE_TOOLS.FILESYSTEM.EDIT_FILE
          ? { requireReadBeforeWrite: true }
          : {}),
      }),
    ]),
  ),
}) as WorkspaceToolsConfig;
const EXPECTED_TOOLS_CONFIG = canonicalJson(WORKSPACE_TOOLS_CONFIG);

/** True when the workspace has a static filesystem and exactly the code-owned tool configuration (no hooks, background or other tool). */
const isPinnedWorkspace = (workspace: Workspace): boolean =>
  workspace.filesystem !== undefined &&
  canonicalJson(workspace.getToolsConfig()) === EXPECTED_TOOLS_CONFIG;

const MUTATING_FILESYSTEM_METHODS: ReadonlySet<PropertyKey> = new Set([
  'writeFile',
  'appendFile',
  'deleteFile',
  'copyFile',
  'moveFile',
  'mkdir',
  'rmdir',
]);

interface ProviderCalls {
  /** A mutating filesystem method was entered. */
  enteredMutation: boolean;
  /** Host refusals of rejected non-mutating calls, whether or not Mastra let the error through. */
  readRefusals: LocalToolRefusal[];
}

/** Views the workspace through a filesystem that records what the call did before delegating. */
function trackProvider(
  workspace: Workspace,
  calls: ProviderCalls,
  hostRefusalOf: RefusalOf | undefined,
): Workspace {
  const fs = workspace.filesystem as NonNullable<Workspace['filesystem']>;
  const trackedFs = new Proxy(fs, {
    get(target, prop) {
      const member = (target as unknown as Record<PropertyKey, unknown>)[prop];
      if (typeof member !== 'function') {
        return member;
      }
      const method = member as (...a: unknown[]) => unknown;
      return (...args: unknown[]) => {
        const mutating = MUTATING_FILESYSTEM_METHODS.has(prop);
        if (mutating) {
          calls.enteredMutation = true;
        }
        const result = method.apply(target, args);
        if (!mutating && result instanceof Promise) {
          result.catch((error: unknown) => {
            // A Mastra error that Mastra swallows leaves its result standing (AGT-65).
            const refusal =
              mastraRefusal(error) === undefined
                ? hostRefusalOf?.(error)
                : undefined;
            if (refusal !== undefined) {
              calls.readRefusals.push(refusal);
            }
          });
        }
        return result;
      };
    },
  });
  return new Proxy(workspace, {
    get(target, prop) {
      return prop === 'filesystem'
        ? trackedFs
        : (target as unknown as Record<PropertyKey, unknown>)[prop];
    },
  });
}

/** A read reports a denial wherever it occurred, and a swallowed refusal instead of Mastra's partial result (AGT-65). */
function refusalFor(
  kind: 'read' | 'write',
  thrown: LocalToolRefusal | undefined,
  swallowed: LocalToolRefusal[],
): LocalToolRefusal | undefined {
  if (kind === 'write') {
    return thrown;
  }
  const all = thrown === undefined ? swallowed : [thrown, ...swallowed];
  return all.find((refusal) => refusal.refusal === 'denied') ?? all[0];
}

const recoverable = (code: string, detail?: string): InvocationResult => ({
  outcome:
    detail === undefined
      ? { kind: 'recoverable', code }
      : { kind: 'recoverable', code, detail },
  disposition: { kind: 'known-no-effect' },
});

interface BindingSpec {
  name: string;
  kind: 'read' | 'write';
  tool: MastraTool;
  maxInputBytes: number;
  maxOutputBytes: number;
  refusalOf?: RefusalOf | undefined;
  /** The tracked per-call workspace of a file tool; absent for tools that use no workspace. */
  workspaceFor?: (
    call: { effectKey: string; intentSha256: string; observe: ObserveEffect },
    calls: ProviderCalls,
  ) => Promise<Workspace>;
}

function bindMastraTool(spec: BindingSpec): LocalToolBinding {
  const { name, kind, tool: mastra } = spec;
  const shapeKeys = new Set(Object.keys(mastra.inputSchema.shape));
  const definition = Object.freeze(
    tool({
      description: mastra.description ?? '',
      inputSchema: mastra.inputSchema as never,
    } as never),
  ) as unknown as Tool;

  async function invoke(
    raw: unknown,
    context: InvocationContext,
  ): Promise<InvocationResult> {
    const refused = prevalidateRaw(raw, spec.maxInputBytes, context.signal);
    if (refused !== undefined) {
      return refused;
    }
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return recoverable('invalid-input', 'not-object');
    }
    const rawInputSha256 = sha256(canonicalJson(raw));
    const intentSha256 = sha256(
      canonicalJson({ tool: name, toolVersion: MASTRA_TOOL_VERSION, raw }),
    );
    const custody = (effectiveInput: unknown): InvocationCustody => ({
      rawInputSha256,
      effectiveInput,
      toolVersion: MASTRA_TOOL_VERSION,
      intentSha256,
    });
    const refuse = (detail: string): InvocationResult => ({
      ...recoverable('invalid-input', detail),
      custody: custody(null),
    });

    if (Object.keys(raw).some((key) => !shapeKeys.has(key))) {
      return refuse('unknown-key');
    }
    const parsed = mastra.inputSchema.safeParse(raw);
    if (!parsed.success) {
      return refuse(
        parsed.error.issues
          .map((issue) => `${issue.path.join('.') || '(root)'}:${issue.code}`)
          .join(',')
          .slice(0, 200),
      );
    }
    const effective = parsed.data;
    const result = await settleInvocation({
      isWrite: kind === 'write',
      signal: context.signal,
      effectKey: context.effectKey,
      run: async (observe) => {
        const calls: ProviderCalls = {
          enteredMutation: false,
          readRefusals: [],
        };
        try {
          const workspace = await spec.workspaceFor?.(
            { effectKey: context.effectKey, intentSha256, observe },
            calls,
          );
          let value: unknown;
          try {
            value = await mastra.execute(effective, {
              workspace,
              abortSignal: context.signal,
            });
          } catch (error) {
            throw (
              refusalFor(
                kind,
                mastraRefusal(error) ?? spec.refusalOf?.(error),
                calls.readRefusals,
              ) ?? error
            );
          }
          // Mastra's tree and search tools swallow provider errors and answer with what is left.
          const swallowed = refusalFor(kind, undefined, calls.readRefusals);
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
      },
      project: (value) => {
        let bytes: number;
        try {
          bytes = encoder.encode(JSON.stringify(value) ?? '').length;
        } catch {
          return { ok: false };
        }
        return bytes <= spec.maxOutputBytes
          ? { ok: true, output: value as JSONValue }
          : { ok: false };
      },
    });
    return { ...result, custody: custody(effective) };
  }

  return Object.freeze({ name, kind, definition, invoke });
}

/** The six Mastra file tools under plain names (read_file, write_file, edit_file, list_files, delete, grep). */
export async function workspaceToolBindings(
  baseWorkspace: Workspace,
  options: WorkspaceToolOptions,
): Promise<LocalToolBinding[]> {
  if (baseWorkspace.filesystem === undefined) {
    throw new Error(
      'workspace must have a static filesystem so writes can be tracked',
    );
  }
  if (!isPinnedWorkspace(baseWorkspace)) {
    throw new Error(
      'workspace tools configuration must be WORKSPACE_TOOLS_CONFIG',
    );
  }
  const created = (await createWorkspaceTools(baseWorkspace, {
    workspace: baseWorkspace,
    readTracker: options.readTracker,
  })) as Record<string, MastraTool>;
  return (Object.keys(FILE_TOOLS) as WorkspaceFileToolName[]).map((name) => {
    const mastra = created[name];
    if (mastra === undefined) {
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
        return trackProvider(workspace, calls, options.refusalOf);
      },
    });
  });
}

/** `skill` and `skill_read` over the workspace's pinned skills; `skill_search` is not offered. */
export function skillToolBindings(
  workspace: Workspace,
  policy: WorkspaceToolPolicy = {},
): LocalToolBinding[] {
  if (workspace.skills === undefined) {
    throw new Error('workspace has no skills');
  }
  const created = createSkillTools(workspace.skills) as unknown as Record<
    string,
    MastraTool
  >;
  return (['skill', 'skill_read'] as const).map((name) =>
    bindMastraTool({
      name,
      kind: 'read',
      tool: created[name] as MastraTool,
      maxInputBytes: policy.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES,
      maxOutputBytes: policy.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
    }),
  );
}
