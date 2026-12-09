import {
  DirectoryNotFoundError,
  FileNotFoundError,
  IsDirectoryError,
  NotDirectoryError,
  PermissionError,
  type FileEntry,
  type FileStat,
  type FilesystemGrepOptions,
  type FilesystemGrepResult,
  type FilesystemInfo,
  type ListOptions,
  type WorkspaceFilesystem,
} from '@mastra/core/workspace';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import {
  collectionDocumentVersion,
  collectionEdition,
  collectionContent,
} from '../../db/tables.js';
import { readTexts } from '../../content/content.js';
import { pathViolation } from '../../documents/path.js';
import { editionExists, liveAt, type EditionRef } from '../../editions/read.js';
import { retryOnSerializationFailure } from '../../operations.js';
import { GrepIncompleteError, grepEdition, type GrepLimits } from './grep.js';

export interface EditionFilesystemOptions {
  readonly db: Db;
  readonly edition: EditionRef;
  /**
   * The consumer's authorization (its persisted adoption, or current ordinary rights).
   * Called first in every read's own REPEATABLE READ transaction, before any document
   * data is read. A mount is never a grant: a throwing `authorize` refuses the read.
   * It may take only `FOR SHARE` or `FOR KEY SHARE` row locks, never `lockRoot` or
   * `FOR UPDATE`: the whole transaction, `authorize` included, is retried once on a
   * serialization failure (SQLSTATE 40001).
   */
  readonly authorize: (tx: Tx) => Promise<void>;
  /** Scan bounds of `grep`; defaults to 64 MiB scanned and a 10 s statement timeout. */
  readonly grepLimits?: GrepLimits;
  /** Told which document `readFile` returned, identified by the same authorized read. */
  readonly onRead?: (read: {
    readonly documentId: string;
    readonly path: string;
  }) => void;
}

interface Listed {
  readonly path: string;
  readonly utf8Bytes: number;
  readonly modifiedAt: string;
}

/**
 * Read-only Mastra `WorkspaceFilesystem` over one exact edition (LIB E2 §4). Paths are
 * mount-relative logical paths. There is no `resolveAbsolutePath`, `realpath` or `walk`,
 * and no host path is ever produced. `grep` is native (see `grep.ts`): candidates are
 * narrowed by PostgreSQL, lines are extracted in JavaScript, and a scan bound that stops
 * the search raises `GrepIncompleteError` rather than returning a silent prefix.
 */
export function editionFilesystem(
  options: EditionFilesystemOptions,
): WorkspaceFilesystem {
  const { db, edition, authorize } = options;
  const grepLimits = options.grepLimits ?? { statementTimeoutMs: 10_000 };
  const ref = edition;

  /**
   * One read = one REPEATABLE READ transaction whose first act is `authorize(tx)` (which
   * may take share row locks, so it cannot be read-only). One snapshot means the indexed
   * check and every later grep page agree, so a concurrent edit's prune is never a miss.
   * The read performs no mutation.
   */
  const inReadTransaction = <T>(read: (tx: Tx) => Promise<T>): Promise<T> =>
    retryOnSerializationFailure(() =>
      db.transaction(
        async (tx) => {
          await authorize(tx);
          if (!(await editionExists(tx, ref))) {
            throw new FileNotFoundError('/');
          }
          return read(tx);
        },
        { isolationLevel: 'repeatable read' },
      ),
    );

  const refuse =
    (operation: string) =>
    async (path?: string): Promise<never> => {
      throw new PermissionError(path ?? '/', operation);
    };

  /** Rows of the edition whose logical path is under `directory` ('' = root). */
  const listUnder = async (tx: Tx, directory: string): Promise<Listed[]> => {
    const prefix = directory === '' ? '' : `${directory}/`;
    return tx
      .select({
        path: collectionDocumentVersion.path,
        utf8Bytes: collectionContent.byteLength,
        modifiedAt: collectionEdition.createdAt,
      })
      .from(collectionDocumentVersion)
      .innerJoin(
        collectionContent,
        and(
          eq(
            collectionContent.collectionId,
            collectionDocumentVersion.collectionId,
          ),
          eq(collectionContent.digest, collectionDocumentVersion.bodySha256),
        ),
      )
      .innerJoin(
        collectionEdition,
        and(
          eq(
            collectionEdition.collectionId,
            collectionDocumentVersion.collectionId,
          ),
          eq(collectionEdition.edition, collectionDocumentVersion.fromEdition),
        ),
      )
      .where(
        and(
          liveAt(ref),
          prefix === ''
            ? undefined
            : sql`starts_with(${collectionDocumentVersion.path}, ${prefix})`,
        ),
      )
      .orderBy(asc(collectionDocumentVersion.path));
  };

  /** A directory exists when any document of the edition lies under it; the root always does. */
  const isDirectory = async (tx: Tx, logical: string): Promise<boolean> => {
    if (logical === '') {
      return true;
    }
    const rows = await tx
      .select({ path: collectionDocumentVersion.path })
      .from(collectionDocumentVersion)
      .where(
        and(
          liveAt(ref),
          sql`starts_with(${collectionDocumentVersion.path}, ${`${logical}/`})`,
        ),
      )
      .limit(1);
    return rows.length > 0;
  };

  const findFile = async (tx: Tx, path: string) => {
    const [row] = await tx
      .select({
        documentId: collectionDocumentVersion.documentId,
        digest: collectionDocumentVersion.bodySha256,
        utf8Bytes: collectionContent.byteLength,
        modifiedAt: collectionEdition.createdAt,
      })
      .from(collectionDocumentVersion)
      .innerJoin(
        collectionContent,
        and(
          eq(
            collectionContent.collectionId,
            collectionDocumentVersion.collectionId,
          ),
          eq(collectionContent.digest, collectionDocumentVersion.bodySha256),
        ),
      )
      .innerJoin(
        collectionEdition,
        and(
          eq(
            collectionEdition.collectionId,
            collectionDocumentVersion.collectionId,
          ),
          eq(collectionEdition.edition, collectionDocumentVersion.fromEdition),
        ),
      )
      .where(and(liveAt(ref), eq(collectionDocumentVersion.path, path)));
    return row;
  };

  const filesystem: WorkspaceFilesystem = {
    id: `edition:${ref.collectionId}:${ref.edition}`,
    name: 'edition',
    provider: 'document-collections',
    status: 'ready',
    readOnly: true,

    async getInfo(): Promise<FilesystemInfo> {
      return inReadTransaction(async () => ({
        id: filesystem.id,
        name: filesystem.name,
        provider: filesystem.provider,
        status: 'ready',
        readOnly: true,
        metadata: { edition: ref.edition },
      }));
    },

    async readFile(path: string): Promise<string> {
      const logical = toLogicalPath(path);
      const read = await inReadTransaction(async (tx) => {
        if (logical === undefined) {
          throw new FileNotFoundError(path);
        }
        const file = logical === '' ? undefined : await findFile(tx, logical);
        if (file !== undefined) {
          const text = (
            await readTexts(tx, ref.collectionId, [file.digest])
          ).get(file.digest);
          if (text === undefined) {
            throw new Error('document text is missing');
          }
          return { documentId: file.documentId, path: logical, text };
        }
        if (await isDirectory(tx, logical)) {
          throw new IsDirectoryError(path);
        }
        throw new FileNotFoundError(path);
      });
      options.onRead?.({ documentId: read.documentId, path: read.path });
      return read.text;
    },

    async exists(path: string): Promise<boolean> {
      const logical = toLogicalPath(path);
      return inReadTransaction(async (tx) => {
        if (logical === undefined) {
          return false;
        }
        if (logical !== '' && (await findFile(tx, logical)) !== undefined) {
          return true;
        }
        return isDirectory(tx, logical);
      });
    },

    async stat(path: string): Promise<FileStat> {
      const logical = toLogicalPath(path);
      return inReadTransaction(async (tx) => {
        if (logical === undefined) {
          throw new FileNotFoundError(path);
        }
        const file = logical === '' ? undefined : await findFile(tx, logical);
        if (file !== undefined) {
          const modifiedAt = new Date(file.modifiedAt);
          return {
            name: basename(logical),
            path: `/${logical}`,
            type: 'file',
            size: file.utf8Bytes,
            createdAt: modifiedAt,
            modifiedAt,
          };
        }
        if (!(await isDirectory(tx, logical))) {
          throw new FileNotFoundError(path);
        }
        const [head] = await tx
          .select({ createdAt: collectionEdition.createdAt })
          .from(collectionEdition)
          .where(
            and(
              eq(collectionEdition.collectionId, ref.collectionId),
              eq(collectionEdition.edition, ref.edition),
            ),
          );
        const stamp = new Date(head?.createdAt ?? 0);
        return {
          name: basename(logical),
          path: logical === '' ? '/' : `/${logical}`,
          type: 'directory',
          size: 0,
          createdAt: stamp,
          modifiedAt: stamp,
        };
      });
    },

    async readdir(
      path: string,
      listOptions?: ListOptions,
    ): Promise<FileEntry[]> {
      const logical = toLogicalPath(path);
      return inReadTransaction(async (tx) => {
        if (logical === undefined) {
          throw new DirectoryNotFoundError(path);
        }
        if (logical !== '' && (await findFile(tx, logical)) !== undefined) {
          throw new NotDirectoryError(path);
        }
        const rows = await listUnder(tx, logical);
        if (logical !== '' && rows.length === 0) {
          throw new DirectoryNotFoundError(path);
        }
        return entriesOf(rows, logical, listOptions);
      });
    },

    /**
     * `includeHidden` is a no-op: logical paths have no hidden files. Result paths are
     * relative to the search root, as Mastra's tool joins them back onto it; a file root
     * yields its basename.
     */
    async grep(
      grepOptions: FilesystemGrepOptions,
    ): Promise<FilesystemGrepResult[]> {
      const logical = toLogicalPath(grepOptions.path);
      return inReadTransaction(async (tx) => {
        if (logical === undefined) {
          return [];
        }
        const { results, incomplete } = await grepEdition(tx, ref, {
          pattern: grepOptions.pattern,
          path: logical,
          caseSensitive: grepOptions.caseSensitive,
          maxCountPerFile: grepOptions.maxCountPerFile,
          maxTotalMatches: grepOptions.maxTotalMatches,
          contextLines: grepOptions.contextLines,
          limits: grepLimits,
        });
        if (incomplete !== undefined) {
          throw new GrepIncompleteError(incomplete, grepOptions.path);
        }
        return results.map(({ path, matches }) => ({ path, matches }));
      });
    },

    writeFile: refuse('write'),
    appendFile: refuse('write'),
    deleteFile: refuse('delete'),
    copyFile: refuse('copy'),
    moveFile: refuse('move'),
    mkdir: refuse('mkdir'),
    rmdir: refuse('rmdir'),
  };
  return filesystem;
}

/**
 * Maps a mount-relative path to a logical path: '' is the root, `undefined` is a path no
 * document can have (traversal, backslash, control characters, non-NFC...).
 */
export function toLogicalPath(path: string): string | undefined {
  const trimmed = path.replace(/^\/+/, '').replace(/\/+$/, '');
  if (trimmed === '' || trimmed === '.') {
    return '';
  }
  return pathViolation(trimmed) === undefined ? trimmed : undefined;
}

const basename = (logical: string) =>
  logical === '' ? '/' : (logical.split('/').pop() ?? logical);

function entriesOf(
  rows: readonly Listed[],
  directory: string,
  options?: ListOptions,
): FileEntry[] {
  const prefix = directory === '' ? '' : `${directory}/`;
  const extensions =
    options?.extension === undefined
      ? undefined
      : [options.extension]
          .flat()
          .map((ext) => (ext.startsWith('.') ? ext : `.${ext}`));
  const recursive = options?.recursive === true;
  const maxDepth = options?.maxDepth ?? Number.POSITIVE_INFINITY;
  const entries = new Map<string, FileEntry>();

  for (const row of rows) {
    const segments = row.path.slice(prefix.length).split('/');
    // Mastra's LocalFilesystem lists `maxDepth` levels below the top level (checked in N01).
    const limit = recursive ? Math.min(segments.length, maxDepth + 1) : 1;
    for (let depth = 1; depth <= limit; depth += 1) {
      const relative = segments.slice(0, depth).join('/');
      if (depth === segments.length) {
        if (
          extensions !== undefined &&
          !extensions.some((ext) => relative.endsWith(ext))
        ) {
          continue;
        }
        entries.set(relative, {
          name: recursive ? relative : (segments[depth - 1] ?? relative),
          type: 'file',
          size: row.utf8Bytes,
        });
      } else if (!entries.has(relative)) {
        entries.set(relative, {
          name: recursive ? relative : (segments[depth - 1] ?? relative),
          type: 'directory',
        });
      }
    }
  }
  return [...entries.values()];
}
