import {
  FileExistsError,
  FileNotFoundError,
} from '@offscreen/agents/composition';
import type {
  ObserveEffect,
  FilesystemInfo,
  WorkspaceFilesystem,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/db';
import { prepareText } from '../content/write.js';
import {
  commitChanges,
  type Change,
  type CommitContext,
} from './file-commit.js';
import { fileReads, type FileReads } from './file-reads.js';
import {
  MAX_WORKSPACE_FILE_BYTES,
  normalize,
  WorkspaceRefusal,
} from './files.js';

export {
  MAX_WORKSPACE_FILE_BYTES,
  MAX_WORKSPACE_FILES,
  WorkspaceRefusal,
  workspaceRefusalOf,
} from './files.js';

export interface WorkspaceFilesystemOptions {
  readonly db: Db;
  readonly storyId: string;
  readonly stepId: string;
  readonly attemptId: string;
  /** The call this filesystem serves: a mutation records it with its revisions in one transaction. */
  readonly call: CommitContext['call'];
  readonly observe: ObserveEffect;
}

const contentText = (content: string | Buffer | Uint8Array): string =>
  typeof content === 'string' ? content : Buffer.from(content).toString();

const refuse = (): (() => Promise<never>) => () =>
  Promise.reject(new WorkspaceRefusal('unsupported'));

/** Encodes outside the transaction, as a delta against the file's current text when it has one. */
async function prepare(
  reads: FileReads,
  path: string,
  content: string,
): Promise<Change> {
  if (Buffer.byteLength(content, 'utf8') > MAX_WORKSPACE_FILE_BYTES) {
    throw new WorkspaceRefusal('file-too-large');
  }
  const current = await reads.find(path);
  const base =
    current === undefined
      ? undefined
      : { id: current.textId, text: await reads.textOf(current) };
  return { path: normalize(path), text: await prepareText(content, base) };
}

/** The mutating operations: each commits its changes with the call's row (SP-72, SP-73). */
function fileWrites(
  ctx: CommitContext,
  observe: ObserveEffect,
  reads: FileReads,
): Pick<WorkspaceFilesystem, 'writeFile' | 'deleteFile' | 'moveFile'> {
  const commit = (changes: Change[]) => commitChanges(ctx, observe, changes);
  return {
    async writeFile(path, content, opts) {
      if (opts?.overwrite === false && (await reads.find(path)) !== undefined) {
        throw new FileExistsError(path);
      }
      await commit([await prepare(reads, path, contentText(content))]);
    },

    async deleteFile(path) {
      const file = await reads.find(path);
      if (file === undefined) {
        throw new FileNotFoundError(path);
      }
      await commit([{ path: file.path }]);
    },

    async moveFile(src, dest, opts) {
      const from = await reads.find(src);
      if (from === undefined) {
        throw new FileNotFoundError(src);
      }
      if (opts?.overwrite !== true && (await reads.find(dest)) !== undefined) {
        throw new FileExistsError(dest);
      }
      const moved = await prepare(reads, dest, await reads.textOf(from));
      await commit([moved, { path: from.path }]);
    },
  };
}

/**
 * The Mastra filesystem over one step's workspace, for one tool call (SP-70 to SP-73, SP-196).
 * Paths are mount-relative; directories are implied by paths.
 */
export function workspaceFilesystem(
  options: WorkspaceFilesystemOptions,
): WorkspaceFilesystem {
  const { db, storyId, stepId, attemptId, call, observe } = options;
  const reads = fileReads(db, storyId, stepId);
  const info = {
    id: `workspace:${stepId}`,
    name: 'workspace',
    provider: 'story-play',
    status: 'ready',
    readOnly: false,
  } as const satisfies FilesystemInfo;
  return {
    ...info,
    getInfo: () => Promise.resolve(info),
    ...reads.operations,
    ...fileWrites({ db, storyId, stepId, attemptId, call }, observe, reads),
    appendFile: refuse(),
    copyFile: refuse(),
    mkdir: refuse(),
    rmdir: refuse(),
  };
}
