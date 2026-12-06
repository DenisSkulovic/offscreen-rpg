import { randomUUID } from 'node:crypto';
import {
  DirectoryNotFoundError,
  FileExistsError,
  FileNotFoundError,
  FilesystemError,
  IsDirectoryError,
  NotDirectoryError,
  PermissionError,
  StaleFileError,
  type FileContent,
  type FileEntry,
  type FileStat,
  type FilesystemInfo,
  type ListOptions,
  type CopyOptions,
  type WorkspaceFilesystem,
  type WriteOptions,
} from '@mastra/core/workspace';
import { sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import { lockContentScopeShared } from '../admission/command.js';
import type { Fence } from '../attempts/fence.js';
import {
  ContentErasedError,
  prepareContent,
  putContent,
  readContentTexts,
  type PreparedContent,
} from '../content/content.js';
import { recordEffect, type Invocation } from '../effects/effects.js';
import type { ReadFence } from '../effects/read-fence.js';
import {
  EffectHeldError,
  insertReceipt,
  lookupReceipt,
  type WorkingResult,
} from './receipts.js';
import { checkWriteQuota, type QuotaViolation } from './quotas.js';
import {
  allocateRevision,
  appendRevision,
  commitRevision,
  fileRow,
  insertFile,
  pointFile,
} from './revisions.js';
import {
  effectiveDocuments,
  listDirectory,
  toWorkingPath,
  tokenMatches,
  type EffectiveDocument,
  type WorkingArea,
} from './views.js';

const MEDIA_TYPE = 'text/plain; charset=utf-8';

/** The model sent something this mount can never hold. Known-no-effect. */
export class InvalidWorkingPathError extends FilesystemError {
  constructor(path: string) {
    super(`invalid path: ${path}`, 'EINVAL', path);
  }
}

/** A working quota refused the write. Known-no-effect. */
export class WorkingQuotaError extends FilesystemError {
  constructor(
    path: string,
    readonly violation: QuotaViolation,
  ) {
    super(`working quota exceeded: ${violation}`, 'EQUOTA', path);
  }
}

/** The effect an erased digest refuses: the model never reads back its own write as erased. */
export class ContentErasedRefusal extends FilesystemError {
  constructor(path: string) {
    super('content-erased', 'ECONTENT_ERASED', path);
  }
}

export interface WorkingFilesystemOptions {
  readonly db: Db;
  readonly storyId: string;
  readonly setId: string;
  readonly area: WorkingArea;
  readonly fence: Fence;
  readonly readFence: ReadFence;
  readonly invocation: Invocation;
  /** Reads a base document's body by its collection digest (wired by the composition; candidate only). */
  readonly readBase?: (tx: Tx, digest: string) => Promise<string>;
  /** `working:<area>` by default; the observation scope of this mount's served revisions. */
  readonly scope?: string;
}

type Refusal =
  | InvalidWorkingPathError
  | WorkingQuotaError
  | ContentErasedRefusal
  | FileExistsError
  | FileNotFoundError
  | IsDirectoryError
  | NotDirectoryError
  | StaleFileError
  | EffectHeldError;

const isRefusal = (error: unknown): error is Refusal =>
  error instanceof FilesystemError || error instanceof EffectHeldError;

/**
 * Mastra `WorkspaceFilesystem` over one working set and area (WVW-07 CHANGE "Provider",
 * WSP E2 §4). Paths are mount-relative; there is no `resolveAbsolutePath` and no host path.
 * `grep` is added by the bounded executor (T05). `mkdir`, `rmdir`, `appendFile` and
 * `copyFile` are refused: directories are implied by paths and the bound tool set does not
 * use them. Document Collections is never written.
 */
export function workingFilesystem(
  options: WorkingFilesystemOptions,
): WorkspaceFilesystem {
  const { db, storyId, setId, area, fence, readFence, invocation } = options;
  const scope = options.scope ?? `working:${area}`;
  const refuse =
    (operation: string) =>
    async (path?: string): Promise<never> => {
      throw new PermissionError(path ?? '/', operation);
    };

  const readTx = <T>(read: (tx: Tx) => Promise<T>): Promise<T> =>
    db.transaction(async (tx) => {
      await readFence(tx);
      return read(tx);
    });

  const bodyOf = async (tx: Tx, doc: EffectiveDocument): Promise<string> => {
    if (doc.origin === 'base') {
      if (options.readBase === undefined)
        throw new Error('base body reader is not wired');
      return options.readBase(tx, doc.digest);
    }
    const text = (await readContentTexts(tx, storyId, [doc.digest])).get(
      doc.digest,
    );
    if (text === undefined) throw new Error('document text is missing');
    return text;
  };

  const findOne = async (tx: Tx, path: string) =>
    (await effectiveDocuments(tx, setId, area, { path }))[0];

  const isDirectory = async (tx: Tx, logical: string) =>
    logical === '' ||
    (await effectiveDocuments(tx, setId, area, { under: logical })).length > 0;

  /** The effect transaction of CHANGE "Read fence": records what was served, or denies the result. */
  const recordServed = (doc: EffectiveDocument): Promise<void> =>
    db.transaction(async (tx) => {
      await lockContentScopeShared(tx, storyId);
      const grant = await fence(tx);
      await recordEffect(tx, {
        attemptId: grant.attemptId,
        invocation,
        status: 'ok',
        resultDigest: doc.digest,
        served: [
          { scope, document_id: doc.documentId, revision: doc.revision },
        ],
      });
      invocation.observe({
        kind: 'served',
        scope,
        documentId: doc.documentId,
        revision: doc.revision,
      });
    });

  /**
   * One write: tx, shared content scope lock, fence, set lock, receipt, then `apply`
   * (CAS, content, revision, file pointer), effect row, receipt. A refusal rolls back and is
   * recorded as a receipt-less effect in its own short transaction.
   */
  const mutate = async (
    path: string,
    apply: (tx: Tx, ctx: { revisionSeq: number }) => Promise<WorkingResult>,
  ): Promise<void> => {
    try {
      await db.transaction(async (tx) => {
        await lockContentScopeShared(tx, storyId);
        const grant = await fence(tx);
        const { revisionSeq } = await allocateRevision(
          tx,
          setId,
          grant.attemptId,
          storyId,
        );
        const replay = await lookupReceipt(
          tx,
          setId,
          invocation.effectKey,
          invocation.intentSha256,
        );
        if (replay.kind === 'different')
          throw new EffectHeldError(invocation.effectKey);
        if (replay.kind === 'same') return;
        const result = await apply(tx, { revisionSeq });
        await commitRevision(tx, setId, revisionSeq);
        await recordEffect(tx, {
          attemptId: grant.attemptId,
          invocation,
          status: 'ok',
          receiptRef: invocation.effectKey,
          ...(result.digest === null ? {} : { resultDigest: result.digest }),
        });
        await insertReceipt(
          tx,
          setId,
          invocation.effectKey,
          invocation.intentSha256,
          result,
        );
      });
    } catch (error) {
      if (error instanceof ContentErasedError) {
        const refusal = new ContentErasedRefusal(path);
        await recordRefusal(refusal);
        throw refusal;
      }
      if (isRefusal(error)) await recordRefusal(error);
      throw error;
    }
    invocation.observe({ kind: 'known-applied' });
  };

  const recordRefusal = async (error: Refusal): Promise<void> => {
    invocation.observe({ kind: 'known-no-effect', reason: error.name });
    if (error instanceof EffectHeldError) return;
    try {
      await db.transaction(async (tx) => {
        await lockContentScopeShared(tx, storyId);
        const grant = await fence(tx);
        await recordEffect(tx, {
          attemptId: grant.attemptId,
          invocation,
          status: 'recoverable',
        });
      });
    } catch (cause) {
      if (!(cause instanceof AuthorityDenied)) throw cause;
    }
  };

  const quota = async (
    tx: Tx,
    path: string,
    input: { createsEntry: boolean; bytes: number; replacedBytes: number },
  ): Promise<void> => {
    const { rows } = await tx.execute<{
      entries: string | number;
      live: string | number;
    }>(sql`
      select (select count(*) from working_file where working_set_id = ${setId}) as entries,
             coalesce((select sum(c.byte_length)
               from working_file f
               join story_play_working_revision r
                 on r.working_set_id = f.working_set_id and r.document_id = f.document_id
                and r.revision_seq = f.current_revision_seq
               join story_play_content c on c.story_id = r.story_id and c.digest = r.content_digest
               where f.working_set_id = ${setId} and f.area = 'candidate' and f.state = 'live'), 0) as live`);
    const violation = checkWriteQuota({
      entries: Number(rows[0]?.entries ?? 0),
      createsEntry: input.createsEntry,
      fileBytes: input.bytes,
      area,
      candidateBytesAfter:
        Number(rows[0]?.live ?? 0) - input.replacedBytes + input.bytes,
    });
    if (violation !== undefined) throw new WorkingQuotaError(path, violation);
  };

  /** A path may not be a directory, and no ancestor of it may be a file. */
  const requireFreePath = async (
    tx: Tx,
    logical: string,
    path: string,
  ): Promise<void> => {
    if (
      (await effectiveDocuments(tx, setId, area, { under: logical })).length > 0
    )
      throw new IsDirectoryError(path);
    const segments = logical.split('/');
    for (let i = 1; i < segments.length; i += 1) {
      const ancestor = segments.slice(0, i).join('/');
      if ((await findOne(tx, ancestor)) !== undefined)
        throw new NotDirectoryError(path);
    }
  };

  /** Records the document at `logical` in the set: revives its discarded row, or creates a new one. */
  const placeLive = async (
    tx: Tx,
    input: {
      existing: EffectiveDocument | undefined;
      logical: string;
      revisionSeq: number;
      digest: string;
    },
  ): Promise<string> => {
    const { existing, logical, revisionSeq, digest } = input;
    const documentId = existing?.documentId ?? randomUUID();
    const write = {
      setId,
      documentId,
      revisionSeq,
      state: 'live' as const,
      path: logical,
    };
    const known =
      existing === undefined ? undefined : await fileRow(tx, setId, documentId);
    if (known === undefined) {
      // The file row precedes its revision row (foreign key); its pointer is the revision.
      await insertFile(tx, {
        ...write,
        area,
        baseVersionId: existing?.baseVersionId ?? null,
      });
      await appendRevision(tx, {
        setId,
        storyId,
        documentId,
        revisionSeq,
        state: 'live',
        digest,
      });
    } else {
      await appendRevision(tx, {
        setId,
        storyId,
        documentId,
        revisionSeq,
        state: 'live',
        digest,
      });
      await pointFile(tx, write);
    }
    return documentId;
  };

  const contentClass = area === 'candidate' ? 'authoritative' : 'optional';

  const toText = (content: FileContent): string =>
    typeof content === 'string'
      ? content
      : Buffer.from(content).toString('utf8');

  const filesystem: WorkspaceFilesystem = {
    id: `working:${setId}:${area}`,
    name: area,
    provider: 'story-play',
    status: 'ready',
    readOnly: false,

    async getInfo(): Promise<FilesystemInfo> {
      return {
        id: filesystem.id,
        name: filesystem.name,
        provider: filesystem.provider,
        status: 'ready',
        readOnly: false,
        metadata: { area },
      };
    },

    async readFile(path: string): Promise<string> {
      const logical = toWorkingPath(path);
      if (logical === undefined) throw new FileNotFoundError(path);
      const { doc, text } = await readTx(async (tx) => {
        const found = logical === '' ? undefined : await findOne(tx, logical);
        if (found === undefined) {
          if (await isDirectory(tx, logical)) throw new IsDirectoryError(path);
          throw new FileNotFoundError(path);
        }
        return { doc: found, text: await bodyOf(tx, found) };
      });
      await recordServed(doc);
      return text;
    },

    async exists(path: string): Promise<boolean> {
      const logical = toWorkingPath(path);
      if (logical === undefined) return false;
      return readTx(async (tx) =>
        logical !== '' && (await findOne(tx, logical)) !== undefined
          ? true
          : isDirectory(tx, logical),
      );
    },

    async stat(path: string): Promise<FileStat> {
      const logical = toWorkingPath(path);
      if (logical === undefined) throw new FileNotFoundError(path);
      return readTx(async (tx) => {
        const doc = logical === '' ? undefined : await findOne(tx, logical);
        if (doc !== undefined) {
          const modifiedAt = new Date(doc.revision);
          return {
            name: logical.split('/').pop() ?? logical,
            path: `/${logical}`,
            type: 'file' as const,
            size: doc.byteLength,
            createdAt: modifiedAt,
            modifiedAt,
          };
        }
        if (!(await isDirectory(tx, logical)))
          throw new FileNotFoundError(path);
        const epoch = new Date(0);
        return {
          name: logical === '' ? '/' : (logical.split('/').pop() ?? logical),
          path: logical === '' ? '/' : `/${logical}`,
          type: 'directory' as const,
          size: 0,
          createdAt: epoch,
          modifiedAt: epoch,
        };
      });
    },

    async readdir(
      path: string,
      listOptions?: ListOptions,
    ): Promise<FileEntry[]> {
      const logical = toWorkingPath(path);
      if (logical === undefined) throw new DirectoryNotFoundError(path);
      return readTx(async (tx) => {
        if (logical !== '' && (await findOne(tx, logical)) !== undefined)
          throw new NotDirectoryError(path);
        const docs = await effectiveDocuments(tx, setId, area, {
          under: logical,
        });
        if (logical !== '' && docs.length === 0)
          throw new DirectoryNotFoundError(path);
        if (listOptions?.recursive === true) {
          const prefix = logical === '' ? '' : `${logical}/`;
          return docs.map((d) => ({
            name: d.path.slice(prefix.length),
            type: 'file' as const,
            size: d.byteLength,
          }));
        }
        return listDirectory(docs, logical);
      });
    },

    async writeFile(
      path: string,
      content: FileContent,
      writeOptions?: WriteOptions,
    ): Promise<void> {
      const logical = toWorkingPath(path);
      if (logical === undefined || logical === '') {
        const refusal = new InvalidWorkingPathError(path);
        await recordRefusal(refusal);
        throw refusal;
      }
      // Encode before the transaction, against the captured text this write edits.
      let prepared: PreparedContent;
      try {
        const captured = await readTx(async (tx) => {
          const doc = await findOne(tx, logical);
          if (doc === undefined || doc.origin !== 'working') return undefined;
          return { digest: doc.digest, text: await bodyOf(tx, doc) };
        });
        prepared = await prepareContent({
          text: toText(content),
          ...(captured ? { base: captured } : {}),
        });
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        const refusal = new WorkingQuotaError(path, 'file-bytes');
        await recordRefusal(refusal);
        throw refusal;
      }
      await mutate(path, async (tx, { revisionSeq }) => {
        const existing = await findOne(tx, logical);
        if (existing === undefined) await requireFreePath(tx, logical, path);
        else if (writeOptions?.overwrite === false)
          throw new FileExistsError(path);
        const expected = writeOptions?.expectedMtime;
        if (
          existing === undefined
            ? expected !== undefined
            : !tokenMatches(expected, existing.revision)
        )
          throw new StaleFileError(
            path,
            expected!,
            new Date(existing?.revision ?? 0),
          );
        await quota(tx, path, {
          createsEntry:
            existing === undefined ||
            (await fileRow(tx, setId, existing.documentId)) === undefined,
          bytes: prepared.byteLength,
          replacedBytes:
            existing?.origin === 'working' ? existing.byteLength : 0,
        });
        await putContent(tx, storyId, prepared, MEDIA_TYPE, contentClass);
        await placeLive(tx, {
          existing,
          logical,
          revisionSeq,
          digest: prepared.digest,
        });
        return {
          kind: 'write',
          path: logical,
          revision: revisionSeq,
          digest: prepared.digest,
        };
      });
    },

    async deleteFile(path: string): Promise<void> {
      const logical = toWorkingPath(path);
      if (logical === undefined || logical === '') {
        const refusal = new InvalidWorkingPathError(path);
        await recordRefusal(refusal);
        throw refusal;
      }
      await mutate(path, async (tx, { revisionSeq }) => {
        const doc = await findOne(tx, logical);
        if (doc === undefined) throw new FileNotFoundError(path);
        // A base document leaves a tombstone (candidate only); a new document is discarded.
        const state =
          area === 'candidate' && doc.baseVersionId !== null
            ? 'removed'
            : 'discarded';
        const write = {
          setId,
          documentId: doc.documentId,
          revisionSeq,
          state,
          path: logical,
        } as const;
        if ((await fileRow(tx, setId, doc.documentId)) === undefined) {
          await insertFile(tx, {
            ...write,
            area,
            baseVersionId: doc.baseVersionId,
          });
          await appendRevision(tx, {
            setId,
            storyId,
            documentId: doc.documentId,
            revisionSeq,
            state,
            digest: null,
          });
        } else {
          await appendRevision(tx, {
            setId,
            storyId,
            documentId: doc.documentId,
            revisionSeq,
            state,
            digest: null,
          });
          await pointFile(tx, write);
        }
        return {
          kind: 'delete',
          path: logical,
          revision: revisionSeq,
          digest: null,
        };
      });
    },

    async moveFile(
      src: string,
      dest: string,
      moveOptions?: CopyOptions,
    ): Promise<void> {
      const from = toWorkingPath(src);
      const to = toWorkingPath(dest);
      if (from === undefined || from === '' || to === undefined || to === '') {
        const refusal = new InvalidWorkingPathError(
          from === undefined || from === '' ? src : dest,
        );
        await recordRefusal(refusal);
        throw refusal;
      }
      // A base document gains a story content row under its new identity row (same body).
      let baseBody: PreparedContent | undefined;
      const peek = await readTx(async (tx) => {
        const doc = await findOne(tx, from);
        return doc === undefined
          ? undefined
          : {
              doc,
              text: doc.origin === 'base' ? await bodyOf(tx, doc) : undefined,
            };
      });
      if (peek?.text !== undefined)
        baseBody = await prepareContent({ text: peek.text });
      await mutate(src, async (tx, { revisionSeq }) => {
        const doc = await findOne(tx, from);
        if (doc === undefined) throw new FileNotFoundError(src);
        if (peek?.doc.digest !== doc.digest)
          throw new StaleFileError(
            src,
            new Date(peek?.doc.revision ?? 0),
            new Date(doc.revision),
          );
        if (from === to) throw new FileExistsError(dest);
        if ((await findOne(tx, to)) !== undefined)
          throw new FileExistsError(dest);
        if (moveOptions?.overwrite === true) throw new FileExistsError(dest);
        await requireFreePath(tx, to, dest);
        await quota(tx, dest, {
          createsEntry:
            (await fileRow(tx, setId, doc.documentId)) === undefined,
          bytes: doc.byteLength,
          replacedBytes: doc.origin === 'working' ? doc.byteLength : 0,
        });
        if (baseBody !== undefined)
          await putContent(tx, storyId, baseBody, MEDIA_TYPE, contentClass);
        await placeLive(tx, {
          existing: doc,
          logical: to,
          revisionSeq,
          digest: doc.digest,
        });
        return {
          kind: 'move',
          path: to,
          revision: revisionSeq,
          digest: doc.digest,
        };
      });
    },

    appendFile: refuse('append'),
    copyFile: refuse('copy'),
    mkdir: refuse('mkdir'),
    rmdir: refuse('rmdir'),
  };
  return filesystem;
}
