// The pinned Mastra Workspace (AGT-59, AGT-60): its code-owned tool configuration.
import { WORKSPACE_TOOLS } from '@mastra/core/workspace';
import type {
  AnyWorkspace,
  WorkspaceFilesystem,
  WorkspaceToolsConfig,
} from '@mastra/core/workspace';
import { canonicalJson } from '../canonical-json.mapper.js';
import type { WorkspaceFileToolName } from './workspace-tool.types.js';

/** The static filesystem, or undefined: Mastra types `AnyWorkspace.filesystem` as always present. */
export const findFilesystem = (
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

export const isFileToolName = (name: string): name is WorkspaceFileToolName =>
  Object.hasOwn(FILE_TOOLS, name);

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
  findFilesystem(workspace) !== undefined &&
  canonicalJson(workspace.getToolsConfig()) === EXPECTED_TOOLS_CONFIG;
