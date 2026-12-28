import { FileNotFoundError } from '@offscreen/agents/composition';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import { storedTextId } from '../../../story/stored-text.rules.js';
import type { StoryAccessService } from '../../../story/story-access.service.js';
import { finishOf } from '../../../story/step-finish.rules.js';
import { StoryErased } from '../../../story/story-play.errors.js';
import type { TurnRecordService } from '@offscreen/agents/persistence';
import { WorkspaceRefusal } from './workspace.errors.js';
import type { WorkspaceRepository } from './workspace.repository.js';
import {
  countAfter,
  hasDirectory,
  MAX_WORKSPACE_FILE_BYTES,
  MAX_WORKSPACE_FILES,
  normalize,
} from './workspace.rules.js';
import type { Change, CurrentFile, WriteCall } from './workspace.types.js';

/** A step's private files (SP-43, SP-71 to SP-74, SP-193). Paths are relative to the workspace. */
export class WorkspaceService {
  constructor(
    private readonly records: Pick<
      WorkspaceRepository,
      keyof WorkspaceRepository
    >,
    private readonly turns: Pick<TurnRecordService, 'recordApplied'>,
    private readonly texts: Pick<
      TextStoreService,
      'prepareText' | 'putText' | 'readText' | 'isScopeErased'
    >,
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'lockStory'
    >,
  ) {}

  async listLive(stepId: string): Promise<CurrentFile[]> {
    return await this.records.listLive(stepId);
  }

  async find(stepId: string, path: string): Promise<CurrentFile | undefined> {
    const files = await this.records.listLive(stepId);
    return files.find((f) => f.path === normalize(path));
  }

  async isDirectory(stepId: string, path: string): Promise<boolean> {
    return (
      normalize(path) === '' ||
      hasDirectory(await this.records.listLive(stepId), path)
    );
  }

  async readText(storyId: string, file: CurrentFile): Promise<string> {
    const text = await this.access.inTransaction((tx) =>
      this.texts.readText(tx, storyId, file.textId),
    );
    if (text === undefined) {
      throw new FileNotFoundError(file.path);
    }
    return text;
  }

  /** Encodes outside the transaction, as a delta against the file's current text when it has one. */
  async prepare(
    { storyId, path }: { readonly storyId: string; readonly path: string },
    content: string,
    current: CurrentFile | undefined,
  ): Promise<Change> {
    if (Buffer.byteLength(content, 'utf8') > MAX_WORKSPACE_FILE_BYTES) {
      throw new WorkspaceRefusal('file-too-large');
    }
    const base =
      current === undefined
        ? undefined
        : { id: current.textId, text: await this.readText(storyId, current) };
    return {
      path: normalize(path),
      text: await this.texts.prepareText(content, base),
    };
  }

  /** One transaction: the call row, then each revision. The step must not have published. */
  async commit(call: WriteCall, changes: readonly Change[]): Promise<void> {
    const { storyId, stepId } = call;
    await this.access.inTransaction(async (tx) => {
      await this.access.lockStory(tx, storyId);
      if (await this.texts.isScopeErased(tx, storyId)) {
        throw new StoryErased(storyId);
      }
      const step = await this.records.lockStep(tx, stepId);
      if (
        step === undefined ||
        finishOf({ publishedPassage: step.published }, step.setup) !== undefined
      ) {
        throw new WorkspaceRefusal('workspace-closed');
      }
      const files = await this.records.listLive(stepId, tx);
      if (countAfter(files, changes) > MAX_WORKSPACE_FILES) {
        throw new WorkspaceRefusal('too-many-files');
      }
      const { attemptId } = call;
      const turn = { scopeId: storyId, turnId: attemptId };
      await this.turns.recordApplied(tx, turn, call);
      for (const change of changes) {
        const textId =
          change.text === undefined
            ? null
            : storedTextId(
                storyId,
                await this.texts.putText(tx, storyId, change.text),
              );
        await this.records.saveRevision(tx, call, change.path, textId);
      }
    });
  }
}
