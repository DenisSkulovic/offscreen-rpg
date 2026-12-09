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
  parseJsonText,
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
/** Code-owned marker an authority error carries so Agents matches it without importing a domain package. */
export const AUTHORITY_DENIED_MARKER: unique symbol = Symbol.for(
  'offscreen.authority-denied',
) as never;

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

const recoverable = (code: string, detail?: string): InvocationResult => ({
  outcome:
    detail === undefined
      ? { kind: 'recoverable', code }
      : { kind: 'recoverable', code, detail },
  disposition: { kind: 'known-no-effect' },
});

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

/** Transient codec saturation, matched by name or the domain filesystem's code (no domain import). */
function isContentBusy(error: unknown): boolean {
  const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };
  return name === 'CodecBusyError' || code === 'ECONTENT_BUSY';
}

function isAuthorityDenied(error: unknown): boolean {
  if (error === null || typeof error !== 'object') {
    return false;
  }
  return (
    (error as { name?: unknown }).name === 'AuthorityDenied' &&
    (error as Record<symbol, unknown>)[AUTHORITY_DENIED_MARKER] === true
  );
}

const authorityDenied = () =>
  new LocalToolRefusal('denied', 'authority-denied');

/** Maps a thrown Mastra or authority error to the owner's refusal; settleInvocation trusts it only after known-no-effect. */
function refusalOf(error: unknown): LocalToolRefusal | undefined {
  if (error === null || typeof error !== 'object') {
    return undefined;
  }
  const name = (error as { name?: unknown }).name;
  if (isAuthorityDenied(error)) {
    return authorityDenied();
  }
  if (name === 'PermissionError') {
    return new LocalToolRefusal('failed', 'permission-error');
  } // never `denied`
  if (isContentBusy(error)) {
    return new LocalToolRefusal('recoverable', 'busy');
  }
  if ((error as { code?: unknown }).code === 'ECONTENT_ERASED') {
    return new LocalToolRefusal('recoverable', 'content-erased');
  }
  // Domain filesystem refusals cross this boundary by name. Only the three MoveRefusal
  // codes are recoverable, and only after the provider has reported no effect.
  if (name === 'MoveRefusal') {
    const code = (error as { code?: unknown }).code;
    if (
      code === 'cross-area-move' ||
      code === 'unknown-mount' ||
      code === 'published-passage'
    ) {
      return new LocalToolRefusal('recoverable', code);
    }
  }
  const code = typeof name === 'string' ? MASTRA_REFUSALS[name] : undefined;
  return code === undefined
    ? undefined
    : new LocalToolRefusal('recoverable', code);
}

const WRITE_TRACKED: ReadonlySet<string> = new Set([
  WORKSPACE_TOOLS.FILESYSTEM.WRITE_FILE,
  WORKSPACE_TOOLS.FILESYSTEM.EDIT_FILE,
]);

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
        ...(WRITE_TRACKED.has(spec.mastra)
          ? { requireReadBeforeWrite: true }
          : {}),
      }),
    ]),
  ),
}) as WorkspaceToolsConfig;

/** True when the workspace's tool configuration carries the code-owned enabled set, names and read-before-write. */
function matchesToolsConfig(workspace: Workspace): boolean {
  const actual = workspace.getToolsConfig() as
    | Record<
        string,
        | {
            enabled?: unknown;
            name?: unknown;
            requireReadBeforeWrite?: unknown;
          }
        | boolean
        | undefined
      >
    | undefined;
  if (actual === undefined || actual['enabled'] !== false) {
    return false;
  }
  // Code-owned tools run inline and unhooked: no lifecycle hooks and no background defaults.
  if (actual['hooks'] !== undefined || actual['background'] !== undefined) {
    return false;
  }
  const expected = WORKSPACE_TOOLS_CONFIG as Record<
    string,
    | { enabled?: unknown; name?: unknown; requireReadBeforeWrite?: unknown }
    | boolean
  >;
  const known = new Set(
    Object.values(FILE_TOOLS).map((spec) => spec.mastra as string),
  );
  for (const key of known) {
    const want = expected[key] as {
      enabled: unknown;
      name: unknown;
      requireReadBeforeWrite?: unknown;
    };
    const got = actual[key];
    if (typeof got !== 'object' || got === null) {
      return false;
    }
    if (
      got.enabled !== want.enabled ||
      got.name !== want.name ||
      got.requireReadBeforeWrite !== want.requireReadBeforeWrite
    ) {
      return false;
    }
    if (
      (got as { hooks?: unknown }).hooks !== undefined ||
      (got as { background?: unknown }).background !== undefined
    ) {
      return false;
    }
  }
  // No other tool may be enabled.
  return Object.entries(actual).every(
    ([key, value]) =>
      known.has(key) ||
      typeof value !== 'object' ||
      value === null ||
      (value as { enabled?: unknown }).enabled !== true,
  );
}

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
  entered: boolean;
  /** A non-mutating method rejected as denied or busy, whether or not Mastra let the error through. */
  denied: boolean;
  busy: boolean;
}

/** Views the workspace through a filesystem that records what the call did before delegating. */
function trackProvider(workspace: Workspace, calls: ProviderCalls): Workspace {
  const fs = workspace.filesystem;
  if (fs === undefined) {
    throw new LocalToolRefusal('failed', 'workspace-config-mismatch');
  }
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
          calls.entered = true;
        }
        const result = method.apply(target, args);
        if (!mutating && result instanceof Promise) {
          result.catch((error: unknown) => {
            if (isAuthorityDenied(error)) {
              calls.denied = true;
            }
            if (isContentBusy(error)) {
              calls.busy = true;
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

interface BindingSpec {
  name: string;
  kind: 'read' | 'write';
  tool: MastraTool;
  maxInputBytes: number;
  maxOutputBytes: number;
  /** Supplies the workspace for one call; undefined for tools that do not use the workspace. */
  workspaceFor: (call: {
    effectKey: string;
    intentSha256: string;
    observe: ObserveEffect;
  }) => Workspace | Promise<Workspace> | undefined;
  /** True for workspace file tools: their per-call workspace must carry the code-owned configuration and is write-tracked. */
  trackWrites: boolean;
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
    const refuse = (code: string, detail: string): InvocationResult => ({
      ...recoverable(code, detail),
      custody: custody(null),
    });

    if (Object.keys(raw).some((key) => !shapeKeys.has(key))) {
      return refuse('invalid-input', 'unknown-key');
    }
    const parsed = mastra.inputSchema.safeParse(raw);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}:${issue.code}`)
        .join(',')
        .slice(0, 200);
      return refuse('invalid-input', detail);
    }
    const effective = parsed.data;
    const result = await settleInvocation({
      isWrite: kind === 'write',
      signal: context.signal,
      effectKey: context.effectKey,
      run: async (observe) => {
        const calls: ProviderCalls = {
          entered: false,
          denied: false,
          busy: false,
        };
        // Mastra's tree and search tools swallow provider errors and answer with what is left, which
        // would report a denial or saturation as an empty or partial success. Writes keep their own outcome.
        const swallowed = (): LocalToolRefusal | undefined => {
          if (kind !== 'read') {
            return undefined;
          }
          if (calls.denied) {
            return authorityDenied();
          }
          return calls.busy
            ? new LocalToolRefusal('recoverable', 'busy')
            : undefined;
        };
        try {
          let workspace = await spec.workspaceFor({
            effectKey: context.effectKey,
            intentSha256,
            observe,
          });
          if (spec.trackWrites && workspace !== undefined) {
            // A resolver-backed workspace has no static filesystem to track: refuse it.
            if (
              !matchesToolsConfig(workspace) ||
              workspace.filesystem === undefined
            ) {
              throw new LocalToolRefusal('failed', 'workspace-config-mismatch');
            }
            workspace = trackProvider(workspace, calls);
          }
          const value = await mastra.execute(effective, {
            workspace,
            abortSignal: context.signal,
          });
          const hidden = swallowed();
          if (hidden !== undefined) {
            throw hidden;
          }
          return value;
        } catch (error) {
          const refusal = refusalOf(error);
          throw (
            (refusal?.refusal === 'denied' ? refusal : swallowed()) ??
            refusal ??
            error
          );
        } finally {
          // No fact and no mutating filesystem call entered: nothing can have committed.
          if (!calls.entered) {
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

  async function invokeText(
    text: string,
    context: InvocationContext,
  ): Promise<InvocationResult> {
    const parsed = parseJsonText(text, spec.maxInputBytes);
    return 'refusal' in parsed ? parsed.refusal : invoke(parsed.value, context);
  }

  return Object.freeze({ name, kind, definition, invoke, invokeText });
}

/** The six Mastra file tools under plain names (read_file, write_file, edit_file, list_files, delete, grep). */
export async function workspaceToolBindings(
  baseWorkspace: Workspace,
  options: WorkspaceToolOptions,
): Promise<LocalToolBinding[]> {
  if (!matchesToolsConfig(baseWorkspace)) {
    throw new Error(
      'workspace tools configuration must be WORKSPACE_TOOLS_CONFIG',
    );
  }
  if (baseWorkspace.filesystem === undefined) {
    throw new Error(
      'workspace must have a static filesystem so writes can be tracked',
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
      workspaceFor: (call) =>
        options.resolveWorkspace({ ...call, toolName: name }),
      trackWrites: true,
    });
  });
}

/** `skill` and `skill_read` over the workspace's pinned skills; `skill_search` is not offered. */
export function skillToolBindings(
  workspace: Workspace,
  policy: { maxInputBytes?: number; maxOutputBytes?: number } = {},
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
      workspaceFor: () => undefined,
      trackWrites: false,
    }),
  );
}
