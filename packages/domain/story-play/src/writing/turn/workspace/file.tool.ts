import {
  createToolServices,
  FileExistsError,
  FileNotFoundError,
  IsDirectoryError,
  Workspace,
  WORKSPACE_TOOLS_CONFIG,
  type AnyWorkspace,
  type FilesystemInfo,
  type FileStat,
  type LocalToolBinding,
  type ObserveEffect,
  type SkillSource,
  type WorkspaceFilesystem,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/db';
import type { ProfilePinService } from '@offscreen/storyteller';
import {
  CALL_INPUT_BYTES,
  PATHS_INPUT_BYTES,
} from '../../../story/story-limits.types.js';
import { StoryErased } from '../../../story/story-play.errors.js';
import type { StoryTool, ToolScope } from '../../../tools/story-tool.types.js';
import { withStatedBound } from '../../../tools/tool-refusal.rules.js';
import { FileReadState } from './file-read.state.js';
import { WorkspaceRefusal } from './workspace.errors.js';
import {
  listEntries,
  normalize,
  rejectUnsupported,
  workspaceRefusalOf,
} from './workspace.rules.js';
import type { WorkspaceService } from './workspace.service.js';
import type { Change, WriteCall } from './workspace.types.js';

/** What a write throws only when it changed nothing. */
const REFUSALS = [
  WorkspaceRefusal,
  StoryErased,
  FileExistsError,
  FileNotFoundError,
] as const;

/** What a filesystem serves: the call that uses it, and who is told of its effect. */
interface FileCall {
  readonly call: WriteCall;
  readonly observe: ObserveEffect;
}

/**
 * The file tools and the captured profile's skill tools (SP-54, SP-70 to SP-73). Each file call gets
 * its own workspace whose filesystem records that call with its revisions.
 */
export class FileTool implements StoryTool {
  constructor(
    private readonly workspace: Pick<WorkspaceService, keyof WorkspaceService>,
    private readonly profiles: Pick<ProfilePinService, 'openSkills'>,
    private readonly db: Db,
  ) {}

  async bind(scope: ToolScope): Promise<LocalToolBinding[]> {
    const { skillVersionIds, attempt } = scope;
    // Skill tools exist only when the captured revision has skills (SP-54).
    const skillSource =
      skillVersionIds.length === 0
        ? undefined
        : await this.profiles.openSkills(this.db, skillVersionIds);
    const workspaceFor = this.composeWorkspaces(scope, skillSource);
    const base = workspaceFor({
      effectKey: `${attempt.attemptId}:base`,
      toolName: 'base',
      intentSha256: '0'.repeat(64),
      observe: () => undefined,
    });
    const { workspaceTools } = createToolServices();
    const files = await workspaceTools.bindFileTools(base, {
      readTracker: new FileReadState(),
      refusalOf: workspaceRefusalOf,
      resolveWorkspace: workspaceFor,
      tools: {
        write_file: { maxInputBytes: CALL_INPUT_BYTES },
        edit_file: { maxInputBytes: CALL_INPUT_BYTES },
        read_file: { maxInputBytes: PATHS_INPUT_BYTES },
        list_files: { maxInputBytes: PATHS_INPUT_BYTES },
        grep: { maxInputBytes: PATHS_INPUT_BYTES },
        delete: { maxInputBytes: PATHS_INPUT_BYTES },
        move_file: { maxInputBytes: PATHS_INPUT_BYTES },
      },
    });
    return [
      ...files.map((binding) =>
        binding.name === 'write_file' || binding.name === 'edit_file'
          ? withStatedBound(binding)
          : binding,
      ),
      ...(base.skills === undefined ? [] : workspaceTools.bindSkillTools(base)),
    ];
  }

  private composeWorkspaces(
    { attempt }: ToolScope,
    skillSource: SkillSource | undefined,
  ) {
    const { storyId, stepId, attemptId } = attempt;
    return (made: {
      effectKey: string;
      toolName: string;
      intentSha256: string;
      observe: ObserveEffect;
    }): AnyWorkspace =>
      new Workspace({
        filesystem: this.composeFilesystem({
          call: {
            storyId,
            stepId,
            attemptId,
            effectKey: made.effectKey,
            tool: made.toolName,
            inputDigest: made.intentSha256,
          },
          observe: made.observe,
        }),
        tools: WORKSPACE_TOOLS_CONFIG,
        ...(skillSource === undefined ? {} : { skills: ['/'], skillSource }),
      });
  }

  /** The Mastra filesystem over one step's workspace, for one tool call; paths are mount-relative. */
  private composeFilesystem(serves: FileCall): WorkspaceFilesystem {
    const info = {
      id: `workspace:${serves.call.stepId}`,
      name: 'workspace',
      provider: 'story-play',
      status: 'ready',
      readOnly: false,
    } as const satisfies FilesystemInfo;
    return {
      ...info,
      getInfo: () => Promise.resolve(info),
      ...this.composeReads(serves.call),
      ...this.composeWrites(serves),
      appendFile: rejectUnsupported,
      copyFile: rejectUnsupported,
      mkdir: rejectUnsupported,
      rmdir: rejectUnsupported,
    };
  }

  private composeReads({
    storyId,
    stepId,
  }: WriteCall): Pick<
    WorkspaceFilesystem,
    'readFile' | 'readdir' | 'exists' | 'stat'
  > {
    const { workspace } = this;
    return {
      readFile: async (path) => {
        const file = await workspace.find(stepId, path);
        if (file === undefined) {
          if (await workspace.isDirectory(stepId, path)) {
            throw new IsDirectoryError(path);
          }
          throw new FileNotFoundError(path);
        }
        return workspace.readText(storyId, file);
      },
      readdir: async (path) => {
        const entries = listEntries(await workspace.listLive(stepId), path);
        if (
          entries.length === 0 &&
          !(await workspace.isDirectory(stepId, path))
        ) {
          throw new FileNotFoundError(path);
        }
        return entries;
      },
      exists: async (path) =>
        (await workspace.find(stepId, path)) !== undefined ||
        (await workspace.isDirectory(stepId, path)),
      stat: (path) => this.describe(stepId, path),
    };
  }

  private async describe(stepId: string, path: string): Promise<FileStat> {
    const file = await this.workspace.find(stepId, path);
    const name = normalize(path).split('/').at(-1) ?? '';
    if (file !== undefined) {
      return {
        name,
        path: file.path,
        type: 'file',
        size: file.byteLength,
        createdAt: file.createdAt,
        modifiedAt: file.createdAt,
      };
    }
    if (!(await this.workspace.isDirectory(stepId, path))) {
      throw new FileNotFoundError(path);
    }
    const now = new Date();
    return {
      name,
      path: normalize(path),
      type: 'directory',
      size: 0,
      createdAt: now,
      modifiedAt: now,
    };
  }

  /** The mutating operations: each commits its changes with the call's row (SP-72, SP-73). */
  private composeWrites(
    serves: FileCall,
  ): Pick<WorkspaceFilesystem, 'writeFile' | 'deleteFile' | 'moveFile'> {
    const { workspace } = this;
    const { storyId, stepId } = serves.call;
    const find = (path: string) => workspace.find(stepId, path);
    const prepare = async (path: string, content: string) =>
      workspace.prepare({ storyId, path }, content, await find(path));
    return {
      writeFile: (path, content, opts) =>
        this.commit(serves, async () => {
          if (opts?.overwrite === false && (await find(path)) !== undefined) {
            throw new FileExistsError(path);
          }
          return [
            await prepare(
              path,
              typeof content === 'string'
                ? content
                : Buffer.from(content).toString(),
            ),
          ];
        }),
      deleteFile: (path) =>
        this.commit(serves, async () => {
          const file = await find(path);
          if (file === undefined) {
            throw new FileNotFoundError(path);
          }
          return [{ path: file.path }];
        }),
      moveFile: (src, dest, opts) =>
        this.commit(serves, async () => {
          const from = await find(src);
          if (from === undefined) {
            throw new FileNotFoundError(src);
          }
          if (opts?.overwrite !== true && (await find(dest)) !== undefined) {
            throw new FileExistsError(dest);
          }
          const moved = await prepare(
            dest,
            await workspace.readText(storyId, from),
          );
          return [moved, { path: from.path }];
        }),
    };
  }

  /**
   * Commits the changes `plan` gives and reports the effect: `known-applied` once written,
   * `known-no-effect` on a refusal, of the plan or of the commit (SP-57).
   */
  private async commit(
    { call, observe }: FileCall,
    plan: () => Promise<readonly Change[]>,
  ): Promise<void> {
    try {
      await this.workspace.commit(call, await plan());
    } catch (error) {
      if (REFUSALS.some((refusal) => error instanceof refusal)) {
        observe({ kind: 'known-no-effect' });
      }
      throw error;
    }
    observe({ kind: 'known-applied', receiptRef: call.effectKey });
  }
}
