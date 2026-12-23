// The Mastra Workspace file and skill tools as bindings (AGT-58, AGT-59).
import type { AnyWorkspace } from '@mastra/core/workspace';
import { createSkillTools, createWorkspaceTools } from '@mastra/core/workspace';
import { LocalToolRefusal } from './invocation.errors.js';
import type { InvocationSettlementService } from './invocation-settlement.service.js';
import type { LocalToolBinding } from './invocation.types.js';
import { isMastraTool } from './mastra-tool.rules.js';
import type { MastraTool } from './mastra-tool.types.js';
import { MastraBoundTool } from './mastra.tool.js';
import { MoveFileTool } from './move-file.tool.js';
import {
  FILE_TOOLS,
  findFilesystem,
  isPinnedWorkspace,
} from './pinned-workspace.rules.js';
import type {
  BoundFileToolName,
  WorkspaceFileToolName,
  WorkspaceToolOptions,
  WorkspaceToolPolicy,
} from './workspace-tool.types.js';

const DEFAULT_MAX_INPUT_BYTES = 1024;
const DEFAULT_MAX_OUTPUT_BYTES = 64 * 1024;

const isFileToolName = (name: string): name is WorkspaceFileToolName =>
  Object.hasOwn(FILE_TOOLS, name);

export class WorkspaceToolService {
  constructor(private readonly settlement: InvocationSettlementService) {}

  /** The six Mastra file tools under plain names and `move_file`. */
  async bindFileTools(
    baseWorkspace: AnyWorkspace,
    options: WorkspaceToolOptions,
  ): Promise<LocalToolBinding[]> {
    if (findFilesystem(baseWorkspace) === undefined) {
      throw new Error(
        'workspace must have a static filesystem so writes can be tracked',
      );
    }
    if (!isPinnedWorkspace(baseWorkspace)) {
      throw new Error(
        'workspace tools configuration must be WORKSPACE_TOOLS_CONFIG',
      );
    }
    const created = await this.createFileTools(baseWorkspace, options);
    return [
      ...Object.keys(FILE_TOOLS)
        .filter(isFileToolName)
        .map((name) => {
          const mastra = created[name];
          if (!isMastraTool(mastra)) {
            throw new Error(`Mastra workspace tool unavailable: ${name}`);
          }
          return this.bindFileTool(
            name,
            FILE_TOOLS[name].kind,
            mastra,
            options,
          );
        }),
      this.bindFileTool('move_file', 'write', new MoveFileTool(), options),
    ];
  }

  /** `skill` and `skill_read` over the workspace's pinned skills; `skill_search` is not offered. */
  bindSkillTools(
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
      return new MastraBoundTool(
        {
          name,
          kind: 'read',
          tool,
          maxInputBytes: policy.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES,
          maxOutputBytes: policy.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
        },
        this.settlement,
      );
    });
  }

  // Mastra types createWorkspaceTools for a workspace without mounts, though its own
  // `AnyWorkspace` names every workspace; the function accepts all of them at run time.
  // It types the created tools as `any`; each is checked before it is bound.
  private createFileTools(
    baseWorkspace: AnyWorkspace,
    { readTracker }: WorkspaceToolOptions,
  ): Promise<Record<string, unknown>> {
    const createTools: (
      workspace: AnyWorkspace,
      configContext: Parameters<typeof createWorkspaceTools>[1],
    ) => Promise<Record<string, unknown>> = createWorkspaceTools;
    return createTools(baseWorkspace, {
      workspace: baseWorkspace,
      readTracker,
    });
  }

  private bindFileTool(
    name: BoundFileToolName,
    kind: 'read' | 'write',
    tool: MastraTool,
    options: WorkspaceToolOptions,
  ): LocalToolBinding {
    const policy = options.tools?.[name];
    return new MastraBoundTool(
      {
        name,
        kind,
        tool,
        maxInputBytes: policy?.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES,
        maxOutputBytes: policy?.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
      },
      this.settlement,
      {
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
      },
    );
  }
}
