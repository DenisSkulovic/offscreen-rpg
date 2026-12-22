// The pinned Mastra Workspace (AGT-59) and what one Mastra tool call did to its provider (AGT-60,
// AGT-64, AGT-65): whether it entered a mutating filesystem method, and which host refusals its
// reads met, even when Mastra swallowed them.
import { WORKSPACE_TOOLS } from '@mastra/core/workspace';
import type {
  AnyWorkspace,
  WorkspaceFilesystem,
  WorkspaceToolsConfig,
} from '@mastra/core/workspace';

import { canonicalJson } from '../canonical-json.js';
import { LocalToolRefusal } from './invocation.js';

/** The static filesystem, or undefined: Mastra types `AnyWorkspace.filesystem` as always present. */
export const filesystemOf = (
  workspace: AnyWorkspace,
): WorkspaceFilesystem | undefined => workspace.filesystem;

export const FILE_TOOLS = {
  read_file: { mastra: WORKSPACE_TOOLS.FILESYSTEM.READ_FILE, kind: 'read' },
  write_file: { mastra: WORKSPACE_TOOLS.FILESYSTEM.WRITE_FILE, kind: 'write' },
  edit_file: { mastra: WORKSPACE_TOOLS.FILESYSTEM.EDIT_FILE, kind: 'write' },
  list_files: { mastra: WORKSPACE_TOOLS.FILESYSTEM.LIST_FILES, kind: 'read' },
  delete: { mastra: WORKSPACE_TOOLS.FILESYSTEM.DELETE, kind: 'write' },
  grep: { mastra: WORKSPACE_TOOLS.FILESYSTEM.GREP, kind: 'read' },
} as const;
export type WorkspaceFileToolName = keyof typeof FILE_TOOLS;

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
export const isPinnedWorkspace = (workspace: AnyWorkspace): boolean =>
  filesystemOf(workspace) !== undefined &&
  canonicalJson(workspace.getToolsConfig()) === EXPECTED_TOOLS_CONFIG;

/** The host's classification of its own provider errors; undefined means the error is not a refusal. */
export type RefusalOf = (error: unknown) => LocalToolRefusal | undefined;

/** Mastra's own refusal errors by class name; the name survives a second copy of `@mastra/core` where `instanceof` would not. */
const MASTRA_REFUSALS: Readonly<Record<string, string>> = {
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
  const name: unknown =
    typeof error === 'object' && error !== null
      ? Reflect.get(error, 'name')
      : undefined;
  if (name === 'PermissionError') {
    return new LocalToolRefusal('failed', 'permission-error');
  }
  const code = typeof name === 'string' ? MASTRA_REFUSALS[name] : undefined;
  return code === undefined
    ? undefined
    : new LocalToolRefusal('recoverable', code);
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

/** What one call did through its tracked workspace. */
export class ProviderCalls {
  /** A mutating filesystem method was entered. */
  enteredMutation = false;
  /** Host refusals of rejected non-mutating calls, whether or not Mastra let the error through. */
  readonly readRefusals: LocalToolRefusal[] = [];

  constructor(private readonly hostRefusalOf: RefusalOf | undefined) {}

  /** The refusal a call reports: a read reports a denial wherever it occurred, and a swallowed refusal over Mastra's partial result. */
  refusal(
    kind: 'read' | 'write',
    thrown: LocalToolRefusal | undefined,
  ): LocalToolRefusal | undefined {
    if (kind === 'write') {
      return thrown;
    }
    const all =
      thrown === undefined ? this.readRefusals : [thrown, ...this.readRefusals];
    return all.find((refusal) => refusal.refusal === 'denied') ?? all[0];
  }

  /** The classification of a thrown error: Mastra's own first, then the host's mapping. */
  classify(error: unknown): LocalToolRefusal | undefined {
    return mastraRefusal(error) ?? this.hostRefusalOf?.(error);
  }

  /**
   * AGT-64: some Mastra tools report a failure in what they return. A write that entered no
   * mutating method changed nothing; grep says `Error:` for a pattern it could not run.
   */
  failureInText(kind: 'read' | 'write', name: string, value: unknown): void {
    if (typeof value !== 'string') {
      return;
    }
    if (kind === 'write' && !this.enteredMutation) {
      throw new LocalToolRefusal('recoverable', 'not-applied', value);
    }
    if (name === 'grep' && value.startsWith('Error: ')) {
      throw new LocalToolRefusal('recoverable', 'invalid-pattern', value);
    }
  }

  private noteRead(result: Promise<unknown>): void {
    result.catch((error: unknown) => {
      // A Mastra error that Mastra swallows leaves its result standing (AGT-65).
      const refusal =
        mastraRefusal(error) === undefined
          ? this.hostRefusalOf?.(error)
          : undefined;
      if (refusal !== undefined) {
        this.readRefusals.push(refusal);
      }
    });
  }

  /** Views the workspace through a filesystem that records what the call did before delegating. */
  track(workspace: AnyWorkspace): AnyWorkspace {
    const fs = filesystemOf(workspace);
    if (fs === undefined) {
      throw new Error('workspace has no filesystem');
    }
    const trackedFs = new Proxy(fs, {
      get: (target, prop) => {
        const member: unknown = Reflect.get(target, prop);
        if (typeof member !== 'function') {
          return member;
        }
        const mutating = MUTATING_FILESYSTEM_METHODS.has(prop);
        return (...args: unknown[]) => {
          this.enteredMutation ||= mutating;
          const result: unknown = Reflect.apply(member, target, args);
          if (!mutating && result instanceof Promise) {
            this.noteRead(result);
          }
          return result;
        };
      },
    });
    return new Proxy(workspace, {
      get: (target, prop) => {
        const member: unknown =
          prop === 'filesystem' ? trackedFs : Reflect.get(target, prop);
        return member;
      },
    });
  }
}
