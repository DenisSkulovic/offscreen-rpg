import {
  DirectoryNotFoundError,
  FileNotFoundError,
  IsDirectoryError,
  NotDirectoryError,
  PermissionError,
  type FileEntry,
  type FileStat,
  type FilesystemInfo,
  type ListOptions,
  type WorkspaceFilesystem,
} from '@mastra/core/workspace';
import { and, asc, eq, sql } from 'drizzle-orm';
import {
  collectionDocumentVersion,
  collectionEdition,
  documentBody,
} from '../../db/tables.js';
import { pathViolation } from '../../documents/path.js';
import { editionExists, liveAt, type EditionRef } from '../../editions/read.js';
import type { Db, Tx } from '../../operations.js';

export interface EditionFilesystemOptions {
  readonly db: Db;
  readonly edition: EditionRef;
  /**
   * The consumer's authorization (its persisted adoption, or current ordinary rights).
   * Called first in every read's own transaction, before any document data is read. A
   * mount is never a grant: a throwing `authorize` refuses the read.
   */
  readonly authorize: (tx: Tx) => Promise<void>;
}

interface Listed {
  readonly path: string;
  readonly utf8Bytes: number;
  readonly modifiedAt: string;
}

/**
 * Read-only Mastra `WorkspaceFilesystem` over one exact edition (LIB E2 §4). Paths are
 * mount-relative logical paths. There is no `resolveAbsolutePath`, `realpath`, `walk` or
 * `grep` (search arrives with WVW-02), and no host path is ever produced.
 */
export function editionFilesystem(
  options: EditionFilesystemOptions,
): WorkspaceFilesystem {
  const { db, edition, authorize } = options;
  const ref = edition;

  /**
   * One read = one ordinary read-committed transaction whose first act is `authorize(tx)`
   * (which may take row locks, so it cannot be read-only). Editions are immutable, so one
   * snapshot is not needed; the read performs no mutation.
   */
  const inReadTransaction = <T>(read: (tx: Tx) => Promise<T>): Promise<T> =>
    db.transaction(async (tx) => {
      await authorize(tx);
      if (!(await editionExists(tx, ref))) throw new FileNotFoundError('/');
      return read(tx);
    });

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
        utf8Bytes: documentBody.utf8Bytes,
        modifiedAt: collectionEdition.createdAt,
      })
      .from(collectionDocumentVersion)
      .innerJoin(
        documentBody,
        eq(documentBody.sha256, collectionDocumentVersion.bodySha256),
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
    if (logical === '') return true;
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
        text: documentBody.text,
        utf8Bytes: documentBody.utf8Bytes,
        modifiedAt: collectionEdition.createdAt,
      })
      .from(collectionDocumentVersion)
      .innerJoin(
        documentBody,
        eq(documentBody.sha256, collectionDocumentVersion.bodySha256),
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
      return inReadTransaction(async (tx) => {
        if (logical === undefined) throw new FileNotFoundError(path);
        const file = logical === '' ? undefined : await findFile(tx, logical);
        if (file !== undefined) return file.text;
        if (await isDirectory(tx, logical)) throw new IsDirectoryError(path);
        throw new FileNotFoundError(path);
      });
    },

    async exists(path: string): Promise<boolean> {
      const logical = toLogicalPath(path);
      return inReadTransaction(async (tx) => {
        if (logical === undefined) return false;
        if (logical !== '' && (await findFile(tx, logical)) !== undefined)
          return true;
        return isDirectory(tx, logical);
      });
    },

    async stat(path: string): Promise<FileStat> {
      const logical = toLogicalPath(path);
      return inReadTransaction(async (tx) => {
        if (logical === undefined) throw new FileNotFoundError(path);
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
        if (!(await isDirectory(tx, logical)))
          throw new FileNotFoundError(path);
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
        if (logical === undefined) throw new DirectoryNotFoundError(path);
        if (logical !== '' && (await findFile(tx, logical)) !== undefined)
          throw new NotDirectoryError(path);
        const rows = await listUnder(tx, logical);
        if (logical !== '' && rows.length === 0)
          throw new DirectoryNotFoundError(path);
        return entriesOf(rows, logical, listOptions);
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
  if (trimmed === '' || trimmed === '.') return '';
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
        )
          continue;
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
