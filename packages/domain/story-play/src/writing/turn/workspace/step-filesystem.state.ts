import {
  FileExistsError,
  FileNotFoundError,
  IsDirectoryError,
  type FilesystemInfo,
  type FileStat,
  type ObserveEffect,
  type WorkspaceFilesystem,
} from '@offscreen/agents/composition';
import { StoryErased } from '../../../story/story-play.errors.js';
import { WorkspaceRefusal } from './workspace.errors.js';
import { listEntries, normalize } from './workspace.rules.js';
import type { WorkspaceService } from './workspace.service.js';
import type { Change, WriteCall } from './workspace.types.js';

/** What a commit throws only when it changed nothing. */
const REFUSALS = [WorkspaceRefusal, StoryErased] as const;

/**
 * The Mastra filesystem over one step's workspace, for one tool call; paths are mount-relative. Each
 * mutating operation commits its changes with the call's row (SP-72, SP-73).
 */
export class StepFilesystem implements WorkspaceFilesystem {
  readonly id: string;
  readonly name = 'workspace';
  readonly provider = 'story-play';
  readonly status = 'ready';
  readonly readOnly = false;

  constructor(
    private readonly workspace: Pick<WorkspaceService, keyof WorkspaceService>,
    private readonly call: WriteCall,
    private readonly observe: ObserveEffect,
  ) {
    this.id = `workspace:${call.stepId}`;
  }

  getInfo(): Promise<FilesystemInfo> {
    const { id, name, provider, status, readOnly } = this;
    return Promise.resolve({ id, name, provider, status, readOnly });
  }

  async readFile(path: string): Promise<string> {
    const { storyId, stepId } = this.call;
    const file = await this.workspace.find(stepId, path);
    if (file === undefined) {
      if (await this.workspace.isDirectory(stepId, path)) {
        throw new IsDirectoryError(path);
      }
      throw new FileNotFoundError(path);
    }
    return this.workspace.readText(storyId, file);
  }

  async readdir(path: string) {
    const { stepId } = this.call;
    const entries = listEntries(await this.workspace.listLive(stepId), path);
    if (
      entries.length === 0 &&
      !(await this.workspace.isDirectory(stepId, path))
    ) {
      throw new FileNotFoundError(path);
    }
    return entries;
  }

  async exists(path: string): Promise<boolean> {
    return (
      (await this.find(path)) !== undefined ||
      (await this.workspace.isDirectory(this.call.stepId, path))
    );
  }

  async stat(path: string): Promise<FileStat> {
    const file = await this.find(path);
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
    if (!(await this.workspace.isDirectory(this.call.stepId, path))) {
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

  async writeFile(
    ...[path, content, opts]: Parameters<WorkspaceFilesystem['writeFile']>
  ): Promise<void> {
    await this.commit(async () => {
      if (opts?.overwrite === false && (await this.find(path)) !== undefined) {
        throw new FileExistsError(path);
      }
      return [
        await this.prepare(
          path,
          typeof content === 'string'
            ? content
            : Buffer.from(content).toString(),
        ),
      ];
    });
  }

  async deleteFile(path: string): Promise<void> {
    await this.commit(async () => {
      const file = await this.find(path);
      if (file === undefined) {
        throw new FileNotFoundError(path);
      }
      return [{ path: file.path }];
    });
  }

  async moveFile(
    ...[src, dest, opts]: Parameters<WorkspaceFilesystem['moveFile']>
  ): Promise<void> {
    await this.commit(async () => {
      const from = await this.find(src);
      if (from === undefined) {
        throw new FileNotFoundError(src);
      }
      if (opts?.overwrite !== true && (await this.find(dest)) !== undefined) {
        throw new FileExistsError(dest);
      }
      const moved = await this.prepare(
        dest,
        await this.workspace.readText(this.call.storyId, from),
      );
      return [moved, { path: from.path }];
    });
  }

  appendFile(): Promise<never> {
    return this.rejectUnsupported();
  }

  copyFile(): Promise<never> {
    return this.rejectUnsupported();
  }

  mkdir(): Promise<never> {
    return this.rejectUnsupported();
  }

  rmdir(): Promise<never> {
    return this.rejectUnsupported();
  }

  private find(path: string) {
    return this.workspace.find(this.call.stepId, path);
  }

  private async prepare(path: string, content: string) {
    return this.workspace.prepare(
      { storyId: this.call.storyId, path },
      content,
      await this.find(path),
    );
  }

  /**
   * Commits the changes `plan` gives and reports the effect: `known-applied` once written,
   * `known-no-effect` when the plan fails or the commit is refused (SP-57).
   */
  private async commit(plan: () => Promise<readonly Change[]>): Promise<void> {
    // A plan only reads, so whatever it throws left nothing changed.
    const changes = await plan().catch((error: unknown) => {
      this.observe({ kind: 'known-no-effect' });
      throw error;
    });
    try {
      await this.workspace.commit(this.call, changes);
    } catch (error) {
      if (REFUSALS.some((refusal) => error instanceof refusal)) {
        this.observe({ kind: 'known-no-effect' });
      }
      throw error;
    }
    this.observe({ kind: 'known-applied', receiptRef: this.call.effectKey });
  }

  private rejectUnsupported(): Promise<never> {
    return Promise.reject(new WorkspaceRefusal('unsupported'));
  }
}
