import {
  createToolServices,
  withStatedBound,
  Workspace,
  WORKSPACE_TOOLS_CONFIG,
  type AnyWorkspace,
  type LocalToolBinding,
  type ObserveEffect,
  type SkillSource,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/db';
import type { ProfilePinService } from '@offscreen/storyteller';
import {
  CALL_INPUT_BYTES,
  CALL_INPUT_COUNTS,
  PATHS_INPUT_BYTES,
} from '../../../story/story-limits.types.js';
import type { StoryTool, ToolScope } from '../../../tools/story-tool.types.js';
import { FileReadState } from './file-read.state.js';
import { StepFilesystem } from './step-filesystem.state.js';
import { toToolRefusal } from './workspace.rules.js';
import type { WorkspaceService } from './workspace.service.js';

/**
 * The file tools and the captured profile's skill tools (SP-54, SP-71 to SP-73). Each file call gets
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
      readTracker: new FileReadState(scope.filesRead),
      refusalOf: toToolRefusal,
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
          ? withStatedBound(binding, CALL_INPUT_BYTES, CALL_INPUT_COUNTS)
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
        filesystem: new StepFilesystem(
          this.workspace,
          {
            storyId,
            stepId,
            attemptId,
            effectKey: made.effectKey,
            tool: made.toolName,
            inputDigest: made.intentSha256,
          },
          made.observe,
        ),
        tools: WORKSPACE_TOOLS_CONFIG,
        ...(skillSource === undefined ? {} : { skills: ['/'], skillSource }),
      });
  }
}
