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
  contentFailureClass,
  prepareContent,
  putContent,
  readContentTexts,
  type PreparedContent,
} from '../content/content.js';
import {
  hasCommittedEffect,
  recordEffect,
  type Disclosure,
  type Invocation,
} from '../effects/effects.js';
import type { ReadFence } from '../effects/read-fence.js';
import {
  EffectHeldError,
  insertReceipt,
  isRolledBackConflict,
  lookupReceipt,
  type WorkingResult,
} from './receipts.js';
import { refuseIfPublishedPassage } from './move.js';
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

/** ESM `FileNotFoundError` for Mastra read-before-write (`instanceof` differs from the static import). */
const mastraWorkspaceEsm = import('@mastra/core/workspace');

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

/** A content decode was refused while the codec's worker was busy: recoverable `busy`. */
export class ContentBusyRefusal extends FilesystemError {
  constructor(path: string) {
    super('busy', 'ECONTENT_BUSY', path);
  }
}

/** A content chain failed verification: fail closed, nothing substituted (`failed`, reason `corrupt`). */
export class ContentCorruptRefusal extends FilesystemError {
  constructor(path: string) {
    super('corrupt', 'ECONTENT_CORRUPT', path);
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
  /** One read operation's aggregate statement deadline; defaults to {@link READ_DEADLINE_MS}. */
  readonly deadlineMs?: number;
  /**
   * Set for a read tool call, whose binding settles one effect over its final result: reads
   * and their refusals write no row here, and each body returned is reported.
   */
  readonly disclose?: (disclosure: Disclosure) => void;
}

/** The same aggregate bound as the grep deadline. */
export const READ_DEADLINE_MS = 5000;
const QUERY_CANCELED = '57014';

type Refusal =
  | InvalidWorkingPathError
  | WorkingQuotaError
  | ContentErasedRefusal
  | ContentBusyRefusal
  | ContentCorruptRefusal
  | FileExistsError
  | FileNotFoundError
  | IsDirectoryError
  | NotDirectoryError
  | StaleFileError
  | EffectHeldError;

const isRefusal = (error: unknown): error is Refusal =>
  error instanceof FilesystemError || error instanceof EffectHeldError;

/** The owner's refusal for an error: a content failure is mapped by class, a filesystem error stands. */
const refusalFor = (error: unknown, path: string): Refusal | undefined => {
  switch (contentFailureClass(error)) {
    case 'content-erased':
      return new ContentErasedRefusal(path);
    case 'busy':
      return new ContentBusyRefusal(path);
    case 'corrupt':
      return new ContentCorruptRefusal(path);
    default:
      if (isRefusal(error)) return error;
      // A deadlock or serialization failure rolled the transaction back: known-no-effect, retryable.
      return isRolledBackConflict(error)
        ? new ContentBusyRefusal(path)
        : undefined;
  }
};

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
  const { disclose } = options;
  const scope = options.scope ?? `working:${area}`;
  const refuse =
    (operation: string) =>
    async (path?: string): Promise<never> => {
      throw new PermissionError(path ?? '/', operation);
    };

  /**
   * The read transaction of CHANGE "Read fence": the read fence, then `read`, which calls
   * `budget` before each statement group so it runs under the remaining operation deadline.
   */
  const readTx = <T>(
    read: (tx: Tx, budget: () => Promise<void>) => Promise<T>,
  ): Promise<T> => {
    const deadlineAt =
      performance.now() + (options.deadlineMs ?? READ_DEADLINE_MS);
    return db.transaction(async (tx) => {
      const budget = async (): Promise<void> => {
        const remaining = deadlineAt - performance.now();
        if (remaining <= 0)
          throw Object.assign(new Error('deadline'), { code: QUERY_CANCELED });
        await tx.execute(
          sql`select set_config('statement_timeout', ${String(Math.max(1, Math.floor(remaining)))}, true)`,
        );
      };
      await budget();
      await readFence(tx);
      return read(tx, budget);
    });
  };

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
  const recordServed = (doc?: EffectiveDocument): Promise<void> =>
    db.transaction(async (tx) => {
      await lockContentScopeShared(tx, storyId);
      const grant = await fence(tx);
      await recordEffect(tx, {
        attemptId: grant.attemptId,
        invocation,
        status: 'ok',
        ...(doc === undefined
          ? {}
          : {
              resultDigest: doc.digest,
              served: [
                { scope, document_id: doc.documentId, revision: doc.revision },
              ],
            }),
      });
    });

  /**
   * One read operation: `run` in the read transaction, then its one effect row (the served
   * document for `readFile`). A refusal, including a mapped content failure, records a
   * `recoverable` row and is rethrown.
   */
  const observed = async <T>(
    path: string,
    run: () => Promise<T>,
    serves: (result: T) => EffectiveDocument | undefined = () => undefined,
  ): Promise<T> => {
    let result: T;
    try {
      result = await run();
    } catch (error) {
      const refusal = refusalFor(error, path);
      if (refusal === undefined) throw error;
      if (disclose === undefined) await recordRefusal(refusal);
      throw refusal;
    }
    const served = serves(result);
    if (disclose === undefined) await recordServed(served);
    else if (served !== undefined)
      disclose({
        observation: {
          scope,
          document_id: served.documentId,
          revision: served.revision,
        },
        ...(served.origin === 'working' ? { source: served.digest } : {}),
      });
    return result;
  };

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
      const refusal = refusalFor(error, path);
      if (refusal === undefined) throw error;
      await recordRefusal(refusal);
      throw refusal;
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
        const { effectKey } = invocation;
        if (await hasCommittedEffect(tx, grant.attemptId, effectKey, 'write'))
          return;
        await recordEffect(tx, {
          attemptId: grant.attemptId,
          invocation,
          status:
            error instanceof ContentCorruptRefusal ? 'failed' : 'recoverable',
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

    readFile(path: string): Promise<string> {
      return observed(
        path,
        async () => {
          const logical = toWorkingPath(path);
          if (logical === undefined) throw new FileNotFoundError(path);
          return readTx(async (tx, budget) => {
            const found =
              logical === '' ? undefined : await findOne(tx, logical);
            if (found === undefined) {
              await budget();
              if (await isDirectory(tx, logical))
                throw new IsDirectoryError(path);
              throw new FileNotFoundError(path);
            }
            await budget();
            return { doc: found, text: await bodyOf(tx, found) };
          });
        },
        (read) => read.doc,
      ).then((read) => read.text);
    },

    exists(path: string): Promise<boolean> {
      return observed(path, async () => {
        const logical = toWorkingPath(path);
        if (logical === undefined) return false;
        return readTx(async (tx, budget) => {
          if (logical !== '' && (await findOne(tx, logical)) !== undefined)
            return true;
          await budget();
          return isDirectory(tx, logical);
        });
      });
    },

    stat(path: string): Promise<FileStat> {
      return observed(path, async () => {
        const logical = toWorkingPath(path);
        if (logical === undefined) throw new FileNotFoundError(path);
        return readTx(async (tx, budget) => {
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
          await budget();
          if (!(await isDirectory(tx, logical))) {
            const { FileNotFoundError: EsmFileNotFoundError } =
              await mastraWorkspaceEsm;
            throw new EsmFileNotFoundError(path);
          }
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
      });
    },

    readdir(path: string, listOptions?: ListOptions): Promise<FileEntry[]> {
      return observed(path, async () => {
        const logical = toWorkingPath(path);
        if (logical === undefined) throw new DirectoryNotFoundError(path);
        return readTx(async (tx, budget) => {
          if (logical !== '' && (await findOne(tx, logical)) !== undefined)
            throw new NotDirectoryError(path);
          await budget();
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
        const captured = await readTx(async (tx, budget) => {
          const doc = await findOne(tx, logical);
          if (doc === undefined || doc.origin !== 'working') return undefined;
          await budget();
          try {
            return { digest: doc.digest, text: await bodyOf(tx, doc) };
          } catch (error) {
            // An erased or corrupt base is no base: the write is a full frame.
            const failure = contentFailureClass(error);
            if (failure === 'content-erased' || failure === 'corrupt')
              return undefined;
            throw error;
          }
        });
        prepared = await prepareContent({
          text: toText(content),
          ...(captured ? { base: captured } : {}),
        });
      } catch (error) {
        const refusal =
          error instanceof RangeError
            ? new WorkingQuotaError(path, 'file-bytes')
            : refusalFor(error, path);
        if (refusal === undefined) throw error;
        await recordRefusal(refusal);
        throw refusal;
      }
      await mutate(path, async (tx, { revisionSeq }) => {
        const existing = await findOne(tx, logical);
        if (existing !== undefined && area === 'candidate')
          await refuseIfPublishedPassage(
            tx,
            storyId,
            existing.documentId,
            path,
          );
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
        if (area === 'candidate')
          await refuseIfPublishedPassage(tx, storyId, doc.documentId, path);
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
      let peek:
        { doc: EffectiveDocument; text: string | undefined } | undefined;
      try {
        peek = await readTx(async (tx, budget) => {
          const doc = await findOne(tx, from);
          if (doc === undefined) return undefined;
          await budget();
          return {
            doc,
            text: doc.origin === 'base' ? await bodyOf(tx, doc) : undefined,
          };
        });
        if (peek?.text !== undefined)
          baseBody = await prepareContent({ text: peek.text });
      } catch (error) {
        const refusal = refusalFor(error, src);
        if (refusal === undefined) throw error;
        await recordRefusal(refusal);
        throw refusal;
      }
      await mutate(src, async (tx, { revisionSeq }) => {
        const doc = await findOne(tx, from);
        if (doc === undefined) throw new FileNotFoundError(src);
        if (area === 'candidate')
          await refuseIfPublishedPassage(tx, storyId, doc.documentId, src);
        if (peek?.doc.digest !== doc.digest)
          throw new StaleFileError(
            src,
            new Date(peek?.doc.revision ?? 0),
            new Date(doc.revision),
          );
        if (from === to) throw new FileExistsError(dest);
        if ((await findOne(tx, to)) !== undefined) {
          throw new FileExistsError(dest);
        }
        if (moveOptions?.overwrite === true) {
          throw new FileExistsError(dest);
        }
        await requireFreePath(tx, to, dest);
        await quota(tx, dest, {
          createsEntry:
            (await fileRow(tx, setId, doc.documentId)) === undefined,
          bytes: doc.byteLength,
          replacedBytes: doc.origin === 'working' ? doc.byteLength : 0,
        });
        if (baseBody !== undefined) {
          await putContent(tx, storyId, baseBody, MEDIA_TYPE, contentClass);
        }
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
