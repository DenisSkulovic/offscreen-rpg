import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  FileExistsError,
  FileNotFoundError,
  IsDirectoryError,
  NotDirectoryError,
  StaleFileError,
  type CopyOptions,
  type FileContent,
  type WriteOptions,
} from '@mastra/core/workspace';
import { sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { contentFailureClass } from '../content/errors.js';
import { lockContentScopeShared } from '../content/locks.js';
import {
  putContent,
  prepareContent,
  type PreparedContent,
} from '../content/write.js';
import type { Fence } from '../writing/attempts/fence.js';
import {
  recordEffect,
  requireOwnEffectKey,
  type Invocation,
} from '../writing/tool-effects/records.js';
import {
  EffectHeldError,
  insertReceipt,
  lookupReceipt,
  type WorkingResult,
} from './receipts.js';
import {
  InvalidWorkingPathError,
  refusalFor,
  WorkingQuotaError,
  type Refusal,
} from './file-errors.js';
import type { WorkingFilesystemOptions } from './filesystem.js';
import { refuseIfPublishedPassage } from './move.js';
import { checkWriteQuota } from './quotas.js';
import type { workingReads } from './read-files.js';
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
  toWorkingPath,
  tokenMatches,
  type EffectiveDocument,
} from './views.js';

const MEDIA_TYPE = 'text/plain; charset=utf-8';

export interface WorkingEditHost {
  readonly db: Db;
  readonly storyId: string;
  readonly setId: string;
  readonly fence: Fence;
  readonly invocation: Invocation;
}

/**
 * The one transaction of every working edit: shared content scope lock, fence, set lock and
 * next `revision_seq`, receipt, `apply`, then the stored revision, effect row and receipt.
 * Replaying the same call changes nothing; the same effect key with another intent is
 * `EffectHeldError`. Anything thrown rolls the whole edit back. The caller turns errors into
 * refusals and reports the outcome to the invocation after this returns.
 */
export async function applyWorkingEdit(
  host: WorkingEditHost,
  apply: (tx: Tx, edit: { revisionSeq: number }) => Promise<WorkingResult>,
): Promise<void> {
  const { db, storyId, setId, fence, invocation } = host;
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
    if (replay.kind === 'different') {
      throw new EffectHeldError(invocation.effectKey);
    }
    if (replay.kind === 'same') {
      return;
    }
    await requireOwnEffectKey(tx, grant.attemptId, invocation);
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
}

/** The write side of one working mount: write, delete and move over {@link applyWorkingEdit}. */
export function workingEdits(
  options: WorkingFilesystemOptions,
  { readTx, bodyOf, findOne }: ReturnType<typeof workingReads>,
  recordRefusal: (error: Refusal) => Promise<void>,
) {
  const { db, storyId, setId, area, fence, invocation } = options;

  /**
   * One write through {@link applyWorkingEdit}. A refusal rolls back and is recorded as a
   * receipt-less effect in its own short transaction.
   */
  const mutate = async (
    path: string,
    apply: Parameters<typeof applyWorkingEdit>[1],
  ): Promise<void> => {
    try {
      await applyWorkingEdit({ db, storyId, setId, fence, invocation }, apply);
    } catch (error) {
      const refusal = refusalFor(error, path);
      if (refusal === undefined) {
        throw error;
      }
      await recordRefusal(refusal);
      throw refusal;
    }
    invocation.observe({ kind: 'known-applied' });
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
    if (violation !== undefined) {
      throw new WorkingQuotaError(path, violation);
    }
  };

  /** A path may not be a directory, and no ancestor of it may be a file. */
  const requireFreePath = async (
    tx: Tx,
    logical: string,
    path: string,
  ): Promise<void> => {
    if (
      (await effectiveDocuments(tx, setId, area, { under: logical })).length > 0
    ) {
      throw new IsDirectoryError(path);
    }
    const segments = logical.split('/');
    for (let i = 1; i < segments.length; i += 1) {
      const ancestor = segments.slice(0, i).join('/');
      if ((await findOne(tx, ancestor)) !== undefined) {
        throw new NotDirectoryError(path);
      }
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

  return {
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
          if (doc?.origin !== 'working') {
            return undefined;
          }
          await budget();
          try {
            return { digest: doc.digest, text: await bodyOf(tx, doc) };
          } catch (error) {
            // An erased or corrupt base is no base: the write is a full frame.
            const failure = contentFailureClass(error);
            if (failure === 'content-erased' || failure === 'corrupt') {
              return undefined;
            }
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
        if (refusal === undefined) {
          throw error;
        }
        await recordRefusal(refusal);
        throw refusal;
      }
      await mutate(path, async (tx, { revisionSeq }) => {
        const existing = await findOne(tx, logical);
        if (existing !== undefined && area === 'candidate') {
          await refuseIfPublishedPassage(
            tx,
            storyId,
            existing.documentId,
            path,
          );
        }
        if (existing === undefined) {
          await requireFreePath(tx, logical, path);
        } else if (writeOptions?.overwrite === false) {
          throw new FileExistsError(path);
        }
        const expected = writeOptions?.expectedMtime;
        if (existing === undefined) {
          if (expected !== undefined) {
            throw new StaleFileError(path, expected, new Date(0));
          }
        } else if (!tokenMatches(expected, existing.revision)) {
          assert.ok(expected !== undefined);
          throw new StaleFileError(path, expected, new Date(existing.revision));
        }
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
        if (doc === undefined) {
          throw new FileNotFoundError(path);
        }
        if (area === 'candidate') {
          await refuseIfPublishedPassage(tx, storyId, doc.documentId, path);
        }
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
          if (doc === undefined) {
            return undefined;
          }
          await budget();
          return {
            doc,
            text: doc.origin === 'base' ? await bodyOf(tx, doc) : undefined,
          };
        });
        if (peek?.text !== undefined) {
          baseBody = await prepareContent({ text: peek.text });
        }
      } catch (error) {
        const refusal = refusalFor(error, src);
        if (refusal === undefined) {
          throw error;
        }
        await recordRefusal(refusal);
        throw refusal;
      }
      await mutate(src, async (tx, { revisionSeq }) => {
        const doc = await findOne(tx, from);
        if (doc === undefined) {
          throw new FileNotFoundError(src);
        }
        if (area === 'candidate') {
          await refuseIfPublishedPassage(tx, storyId, doc.documentId, src);
        }
        if (peek?.doc.digest !== doc.digest) {
          throw new StaleFileError(
            src,
            new Date(peek?.doc.revision ?? 0),
            new Date(doc.revision),
          );
        }
        if (from === to) {
          throw new FileExistsError(dest);
        }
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
  };
}
