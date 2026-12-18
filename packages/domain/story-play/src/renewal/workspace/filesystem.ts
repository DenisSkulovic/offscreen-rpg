import { and, desc, eq, sql } from 'drizzle-orm';
import {
  FileExistsError,
  FileNotFoundError,
  IsDirectoryError,
  type FileEntry,
  type FileStat,
  type FilesystemInfo,
  type WorkspaceFilesystem,
} from '@mastra/core/workspace';
import {
  LocalToolRefusal,
  type ObserveEffect,
} from '@offscreen/agents/composition';
import type { Db, Tx } from '@offscreen/db';
import { lockStoryRoot } from '@offscreen/stories';
import { prepareText, putText, type PreparedText } from '../content/write.js';
import { readTexts } from '../content/read.js';
import { storyStep } from '../db/tables/progression.js';
import { storyToolCall, storyWorkspaceRevision } from '../db/tables/records.js';

/** SP-196: a workspace holds at most 512 files and 8 MiB per file. */
export const MAX_WORKSPACE_FILES = 512;
export const MAX_WORKSPACE_FILE_BYTES = 8 * 1024 * 1024;

/** A change the workspace refuses; `code` is the refusal the tool reports. */
export class WorkspaceRefusal extends Error {
  constructor(
    readonly code:
      'workspace-closed' | 'too-many-files' | 'file-too-large' | 'unsupported',
  ) {
    super(code);
    this.name = 'WorkspaceRefusal';
  }
}

export interface WorkspaceFilesystemOptions {
  readonly db: Db;
  readonly storyId: string;
  readonly stepId: string;
  readonly attemptId: string;
  /** The call this filesystem serves: a mutation records it with its revisions in one transaction. */
  readonly call: {
    readonly effectKey: string;
    readonly tool: string;
    readonly inputDigest: string;
  };
  readonly observe: ObserveEffect;
}

interface CurrentFile {
  readonly path: string;
  readonly revision: number;
  readonly textId: string;
  readonly byteLength: number;
  readonly createdAt: Date;
}

const normalize = (path: string): string =>
  path.replace(/^\/+/, '').replace(/\/+$/, '');

/** The live files of the step: each path's highest revision, unless it is a deletion. */
async function liveFiles(db: Db | Tx, stepId: string): Promise<CurrentFile[]> {
  const { rows } = await db.execute<{
    path: string;
    revision: number;
    text_id: string;
    byte_length: number;
    created_at: Date;
  }>(sql`
    select r.path, r.revision, r.text_id, t.byte_length, r.created_at
    from story_workspace_revision r
    join story_text t on t.id = r.text_id
    where r.step_id = ${stepId} and not r.deleted
      and r.revision = (select max(m.revision) from story_workspace_revision m
                        where m.step_id = r.step_id and m.path = r.path)
    order by r.path`);
  return rows.map((r) => ({
    path: r.path,
    revision: r.revision,
    textId: r.text_id,
    byteLength: r.byte_length,
    createdAt: new Date(r.created_at),
  }));
}

/**
 * The Mastra filesystem over one step's workspace, for one tool call (SP-70 to SP-73, SP-196).
 * Paths are mount-relative; directories are implied by paths. A mutation writes the call's
 * `story_tool_call` row and its revisions in one transaction and then reports `known-applied`.
 */
export function workspaceFilesystem(
  options: WorkspaceFilesystemOptions,
): WorkspaceFilesystem {
  const { db, storyId, stepId, attemptId, call, observe } = options;

  const find = async (path: string) =>
    (await liveFiles(db, stepId)).find((f) => f.path === normalize(path));

  const textOf = async (file: CurrentFile): Promise<string> => {
    const stored = (await readTexts(db, storyId, [file.textId])).get(
      file.textId,
    );
    if (stored?.state !== 'present') {
      throw new FileNotFoundError(file.path);
    }
    return stored.text;
  };

  const isDirectory = async (path: string): Promise<boolean> => {
    const prefix = normalize(path);
    return (
      prefix === '' ||
      (await liveFiles(db, stepId)).some((f) => f.path.startsWith(`${prefix}/`))
    );
  };

  type Change =
    { path: string; text: PreparedText } | { path: string; text?: undefined };

  /** One transaction: the call row, then each revision. The step must not have published. */
  const commit = async (changes: Change[]): Promise<void> => {
    try {
      await write(changes);
    } catch (error) {
      if (error instanceof WorkspaceRefusal) {
        observe({ kind: 'known-no-effect' });
      }
      throw error;
    }
    observe({ kind: 'known-applied', receiptRef: call.effectKey });
  };

  const write = async (changes: Change[]): Promise<void> => {
    await db.transaction(async (tx) => {
      await lockStoryRoot(tx, storyId);
      const [step] = await tx
        .select({ published: storyStep.publishedPassage })
        .from(storyStep)
        .where(eq(storyStep.id, stepId))
        .for('update');
      if (step?.published !== null) {
        throw new WorkspaceRefusal('workspace-closed');
      }
      const live = await liveFiles(tx, stepId);
      const paths = new Set(live.map((f) => f.path));
      for (const change of changes) {
        if (change.text === undefined) {
          paths.delete(change.path);
        } else {
          paths.add(change.path);
        }
      }
      if (paths.size > MAX_WORKSPACE_FILES) {
        throw new WorkspaceRefusal('too-many-files');
      }
      await tx.insert(storyToolCall).values({
        attemptId,
        effectKey: call.effectKey,
        tool: call.tool,
        inputDigest: call.inputDigest,
        state: 'applied',
      });
      for (const change of changes) {
        const [last] = await tx
          .select({ revision: storyWorkspaceRevision.revision })
          .from(storyWorkspaceRevision)
          .where(
            and(
              eq(storyWorkspaceRevision.stepId, stepId),
              eq(storyWorkspaceRevision.path, change.path),
            ),
          )
          .orderBy(desc(storyWorkspaceRevision.revision))
          .limit(1);
        const textId =
          change.text === undefined
            ? null
            : await putText(tx, storyId, change.text);
        await tx.insert(storyWorkspaceRevision).values({
          stepId,
          path: change.path,
          revision: (last?.revision ?? 0) + 1,
          textId,
          deleted: textId === null,
          attemptId,
          toolCallKey: call.effectKey,
        });
      }
    });
  };

  /** Encodes outside the transaction, as a delta against the file's current text when it has one. */
  const prepare = async (path: string, content: string): Promise<Change> => {
    if (Buffer.byteLength(content, 'utf8') > MAX_WORKSPACE_FILE_BYTES) {
      throw new WorkspaceRefusal('file-too-large');
    }
    const current = await find(path);
    const base =
      current === undefined
        ? undefined
        : { id: current.textId, text: await textOf(current) };
    return { path: normalize(path), text: await prepareText(content, base) };
  };

  const contentText = (content: string | Buffer | Uint8Array): string =>
    typeof content === 'string' ? content : Buffer.from(content).toString();

  const refuse = (): (() => Promise<never>) => () =>
    Promise.reject(new WorkspaceRefusal('unsupported'));

  const filesystem: WorkspaceFilesystem = {
    id: `workspace:${stepId}`,
    name: 'workspace',
    provider: 'story-play',
    status: 'ready',
    readOnly: false,

    getInfo(): Promise<FilesystemInfo> {
      return Promise.resolve({
        id: filesystem.id,
        name: filesystem.name,
        provider: filesystem.provider,
        status: 'ready',
        readOnly: false,
      });
    },

    async readFile(path) {
      const file = await find(path);
      if (file === undefined) {
        if (await isDirectory(path)) {
          throw new IsDirectoryError(path);
        }
        throw new FileNotFoundError(path);
      }
      return textOf(file);
    },

    async writeFile(path, content, opts) {
      const target = normalize(path);
      if (opts?.overwrite === false && (await find(target)) !== undefined) {
        throw new FileExistsError(path);
      }
      await commit([await prepare(target, contentText(content))]);
    },

    async deleteFile(path) {
      const file = await find(path);
      if (file === undefined) {
        throw new FileNotFoundError(path);
      }
      await commit([{ path: file.path }]);
    },

    async moveFile(src, dest, opts) {
      const from = await find(src);
      if (from === undefined) {
        throw new FileNotFoundError(src);
      }
      if (opts?.overwrite !== true && (await find(dest)) !== undefined) {
        throw new FileExistsError(dest);
      }
      const moved = await prepare(dest, await textOf(from));
      await commit([moved, { path: from.path }]);
    },

    async readdir(path) {
      const prefix = normalize(path);
      const below = prefix === '' ? '' : `${prefix}/`;
      const entries = new Map<string, FileEntry>();
      for (const file of await liveFiles(db, stepId)) {
        if (!file.path.startsWith(below)) {
          continue;
        }
        const rest = file.path.slice(below.length);
        const [head, ...tail] = rest.split('/');
        if (head === undefined) {
          continue;
        }
        entries.set(
          head,
          tail.length === 0
            ? { name: head, type: 'file', size: file.byteLength }
            : { name: head, type: 'directory' },
        );
      }
      if (entries.size === 0 && !(await isDirectory(path))) {
        throw new FileNotFoundError(path);
      }
      return [...entries.values()];
    },

    async exists(path) {
      return (await find(path)) !== undefined || (await isDirectory(path));
    },

    async stat(path): Promise<FileStat> {
      const file = await find(path);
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
      if (!(await isDirectory(path))) {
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
    },

    appendFile: refuse(),
    copyFile: refuse(),
    mkdir: refuse(),
    rmdir: refuse(),
  };
  return filesystem;
}

/** The host's refusals of this filesystem, for `workspaceToolBindings`' `refusalOf`. */
export function workspaceRefusalOf(
  error: unknown,
): LocalToolRefusal | undefined {
  if (!(error instanceof WorkspaceRefusal)) {
    return undefined;
  }
  return new LocalToolRefusal(
    error.code === 'workspace-closed' ? 'failed' : 'recoverable',
    error.code,
  );
}
