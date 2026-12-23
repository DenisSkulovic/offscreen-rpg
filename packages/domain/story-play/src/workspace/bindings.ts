import {
  Workspace,
  type AnyWorkspace,
  type SkillSource,
  createToolServices,
  WORKSPACE_TOOLS_CONFIG,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/db';
import { CALL_INPUT_BYTES } from '../limits.js';
import { withStatedBound } from './call-bound.js';
import { workspaceFilesystem, workspaceRefusalOf } from './filesystem.js';
import { passageReadBinding } from './passage-tool.js';
import {
  libraryToolBindings,
  type LibraryToolsOptions,
} from './library-tools.js';

/** The read records of one attempt; a write needs the file read since its last change. */
interface FileReadRecord {
  path: string;
  readAt: Date;
  modifiedAtRead: Date;
  scope?: string;
}

class AttemptReadTracker {
  private readonly records = new Map<string, FileReadRecord>();

  recordRead(path: string, modifiedAt: Date, scope?: string): void {
    this.records.set(path, {
      path,
      readAt: new Date(),
      modifiedAtRead: modifiedAt,
      ...(scope === undefined ? {} : { scope }),
    });
  }
  getReadRecord(path: string): FileReadRecord | undefined {
    return this.records.get(path);
  }
  needsReRead(
    path: string,
    currentModifiedAt: Date,
  ): { needsReRead: boolean; reason?: string } {
    const record = this.records.get(path);
    if (record === undefined) {
      return { needsReRead: true, reason: 'not read' };
    }
    return record.modifiedAtRead < currentModifiedAt
      ? { needsReRead: true, reason: 'changed since read' }
      : { needsReRead: false };
  }
  clearReadRecord(path: string): void {
    this.records.delete(path);
  }
  clear(): void {
    this.records.clear();
  }
}

export interface StorytellerWorkspaceOptions {
  readonly db: Db;
  readonly storyId: string;
  readonly stepId: string;
  readonly attemptId: string;
  /** The skills of the captured profile revision, from Storyteller's `SkillSourceService`. */
  readonly skillSource?: SkillSource;
  /** The Libraries the step reads: the story's own at the base, and the capture's references. */
  readonly libraries: Pick<LibraryToolsOptions, 'own' | 'references'>;
}

/**
 * The step's Library tools, workspace file tools and the profile's skill tools as Agents' bindings (SP-54).
 * Each file call gets its own workspace whose filesystem records that call with its revisions.
 */
export async function workspaceBindings(
  options: StorytellerWorkspaceOptions,
): Promise<LocalToolBinding[]> {
  const { db, storyId, stepId, attemptId, skillSource, libraries } = options;
  const workspaceFor = (call: {
    effectKey: string;
    toolName: string;
    intentSha256: string;
    observe: Parameters<typeof workspaceFilesystem>[0]['observe'];
  }): AnyWorkspace =>
    new Workspace({
      filesystem: workspaceFilesystem({
        db,
        storyId,
        stepId,
        attemptId,
        call: {
          effectKey: call.effectKey,
          tool: call.toolName,
          inputDigest: call.intentSha256,
        },
        observe: call.observe,
      }),
      tools: WORKSPACE_TOOLS_CONFIG,
      ...(skillSource === undefined ? {} : { skills: ['/'], skillSource }),
    });
  const base = workspaceFor({
    effectKey: `${attemptId}:base`,
    toolName: 'base',
    intentSha256: '0'.repeat(64),
    observe: () => undefined,
  });
  const { workspaceTools } = createToolServices();
  const files = await workspaceTools.bindFileTools(base, {
    readTracker: new AttemptReadTracker(),
    refusalOf: workspaceRefusalOf,
    resolveWorkspace: workspaceFor,
    tools: {
      write_file: { maxInputBytes: CALL_INPUT_BYTES },
      edit_file: { maxInputBytes: CALL_INPUT_BYTES },
    },
  });
  return [
    ...libraryToolBindings({ db, ...libraries }),
    passageReadBinding({ db, storyId }),
    ...files.map((binding) =>
      binding.name === 'write_file' || binding.name === 'edit_file'
        ? withStatedBound(binding)
        : binding,
    ),
    ...(base.skills === undefined ? [] : workspaceTools.bindSkillTools(base)),
  ];
}
