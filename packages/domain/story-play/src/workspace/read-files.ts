import {
  DirectoryNotFoundError,
  FileNotFoundError,
  IsDirectoryError,
  NotDirectoryError,
  type FileEntry,
  type FileStat,
  type ListOptions,
} from '@mastra/core/workspace';
import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { lockContentScopeShared } from '../content/locks.js';
import { readContentTexts } from '../content/read.js';
import { recordEffect } from '../writing/tool-effects/records.js';
import { refusalFor, type Refusal } from './file-errors.js';
import type { WorkingFilesystemOptions } from './filesystem.js';
import {
  effectiveDocuments,
  listDirectory,
  toWorkingPath,
  type EffectiveDocument,
} from './views.js';

/** ESM `FileNotFoundError` for Mastra read-before-write (`instanceof` differs from the static import). */
const mastraWorkspaceEsm = import('@mastra/core/workspace');

/** The same aggregate bound as the grep deadline. */
export const READ_DEADLINE_MS = 5000;
const QUERY_CANCELED = '57014';

/** The read side of one working mount: its read operations and the lookups edits share. */
export function workingReads(
  options: WorkingFilesystemOptions,
  recordRefusal: (error: Refusal) => Promise<void>,
) {
  const { db, storyId, setId, area, fence, readFence, invocation } = options;
  const { disclose } = options;
  const scope = options.scope ?? `working:${area}`;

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
        if (remaining <= 0) {
          throw Object.assign(new Error('deadline'), { code: QUERY_CANCELED });
        }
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
      if (options.readBase === undefined) {
        throw new Error('base body reader is not wired');
      }
      return options.readBase(tx, doc.digest);
    }
    const text = (await readContentTexts(tx, storyId, [doc.digest])).get(
      doc.digest,
    );
    if (text === undefined) {
      throw new Error('document text is missing');
    }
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
      if (refusal === undefined) {
        throw error;
      }
      if (disclose === undefined) {
        await recordRefusal(refusal);
      }
      throw refusal;
    }
    const served = serves(result);
    if (disclose === undefined) {
      await recordServed(served);
    } else if (served !== undefined) {
      disclose({
        observation: {
          scope,
          document_id: served.documentId,
          revision: served.revision,
        },
        ...(served.origin === 'working' ? { source: served.digest } : {}),
      });
    }
    return result;
  };

  const operations = {
    readFile(path: string): Promise<string> {
      return observed(
        path,
        async () => {
          const logical = toWorkingPath(path);
          if (logical === undefined) {
            throw new FileNotFoundError(path);
          }
          return readTx(async (tx, budget) => {
            const found =
              logical === '' ? undefined : await findOne(tx, logical);
            if (found === undefined) {
              await budget();
              if (await isDirectory(tx, logical)) {
                throw new IsDirectoryError(path);
              }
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
        if (logical === undefined) {
          return false;
        }
        return readTx(async (tx, budget) => {
          if (logical !== '' && (await findOne(tx, logical)) !== undefined) {
            return true;
          }
          await budget();
          return isDirectory(tx, logical);
        });
      });
    },

    stat(path: string): Promise<FileStat> {
      return observed(path, async () => {
        const logical = toWorkingPath(path);
        if (logical === undefined) {
          throw new FileNotFoundError(path);
        }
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
        if (logical === undefined) {
          throw new DirectoryNotFoundError(path);
        }
        return readTx(async (tx, budget) => {
          if (logical !== '' && (await findOne(tx, logical)) !== undefined) {
            throw new NotDirectoryError(path);
          }
          await budget();
          const docs = await effectiveDocuments(tx, setId, area, {
            under: logical,
          });
          if (logical !== '' && docs.length === 0) {
            throw new DirectoryNotFoundError(path);
          }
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
  };

  return { readTx, bodyOf, findOne, operations };
}
