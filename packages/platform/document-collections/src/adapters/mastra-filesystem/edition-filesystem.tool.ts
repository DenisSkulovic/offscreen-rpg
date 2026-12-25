import { PermissionError } from '@mastra/core/workspace';
import type {
  FileEntry,
  FileStat,
  FilesystemInfo,
  ListOptions,
  WorkspaceFilesystem,
} from '@mastra/core/workspace';
import type { Db, Tx } from '@offscreen/db';
import type {
  EditionRef,
  ExactAuthorize,
} from '../../versions/edition.types.js';
import type { SnapshotService } from '../../operations/snapshot.service.js';
import type { EditionFileService } from '../../reading/files/edition-file.service.js';

export interface EditionFilesystemOptions {
  readonly edition: EditionRef;
  /**
   * The consumer's authorization (its persisted adoption, or current ordinary rights).
   * Called first in every read's own REPEATABLE READ transaction, before any document
   * data is read. A mount is never a grant: a throwing `authorize` refuses the read.
   * It may take only `FOR SHARE` or `FOR KEY SHARE` row locks, never `lockRoot` or
   * `FOR UPDATE`: the whole transaction, `authorize` included, is retried once on a
   * serialization failure (SQLSTATE 40001).
   */
  readonly authorize: ExactAuthorize;
  /** Told which document `readFile` returned, identified by the same authorized read. */
  readonly onRead?: (read: {
    readonly documentId: string;
    readonly path: string;
  }) => void;
}

/**
 * Read-only Mastra `WorkspaceFilesystem` over one exact edition. Paths are
 * mount-relative logical paths. There is no `resolveAbsolutePath`, `realpath` or `walk`,
 * and no host path is ever produced. There is no `grep`: Mastra's grep interface has no
 * channel for an incomplete result and falls back to its own unbounded walk on any error,
 * so grep is the direct `grepEdition` route, bound by its caller's deadline and matcher.
 */
export class EditionFilesystem implements WorkspaceFilesystem {
  readonly id: string;
  readonly name = 'edition';
  readonly provider = 'document-collections';
  readonly status = 'ready';
  readonly readOnly = true;

  constructor(
    private readonly db: Db,
    private readonly snapshots: Pick<SnapshotService, 'readSnapshot'>,
    private readonly files: Pick<
      EditionFileService,
      | 'requireEdition'
      | 'readFile'
      | 'fileExists'
      | 'statFile'
      | 'readDirectory'
    >,
    private readonly mount: EditionFilesystemOptions,
  ) {
    const { collectionId, edition } = mount.edition;
    this.id = `edition:${collectionId}:${String(edition)}`;
  }

  /** The name is that of Mastra's contract. */
  readonly getInfo = async (): Promise<FilesystemInfo> =>
    await this.inReadTransaction(() => ({
      id: this.id,
      name: this.name,
      provider: this.provider,
      status: this.status,
      readOnly: this.readOnly,
      metadata: { edition: this.mount.edition.edition },
    }));

  async readFile(path: string): Promise<string> {
    const read = await this.inReadTransaction((tx) =>
      this.files.readFile(tx, this.mount.edition, path),
    );
    this.mount.onRead?.({ documentId: read.documentId, path: read.path });
    return read.text;
  }

  async exists(path: string): Promise<boolean> {
    return await this.inReadTransaction((tx) =>
      this.files.fileExists(tx, this.mount.edition, path),
    );
  }

  async stat(path: string): Promise<FileStat> {
    return await this.inReadTransaction((tx) =>
      this.files.statFile(tx, this.mount.edition, path),
    );
  }

  async readdir(path: string, options?: ListOptions): Promise<FileEntry[]> {
    return await this.inReadTransaction((tx) =>
      this.files.readDirectory(tx, this.mount.edition, path, options),
    );
  }

  async writeFile(path?: string): Promise<never> {
    return await this.refuse('write', path);
  }

  async appendFile(path?: string): Promise<never> {
    return await this.refuse('write', path);
  }

  async deleteFile(path?: string): Promise<never> {
    return await this.refuse('delete', path);
  }

  async copyFile(path?: string): Promise<never> {
    return await this.refuse('copy', path);
  }

  async moveFile(path?: string): Promise<never> {
    return await this.refuse('move', path);
  }

  async mkdir(path?: string): Promise<never> {
    return await this.refuse('mkdir', path);
  }

  async rmdir(path?: string): Promise<never> {
    return await this.refuse('rmdir', path);
  }

  /**
   * One read = one REPEATABLE READ transaction whose first act is `authorize(tx)` (which
   * may take share row locks, so it cannot be read-only). The read performs no mutation.
   */
  private async inReadTransaction<T>(
    read: (tx: Tx) => Promise<T> | T,
  ): Promise<T> {
    return await this.snapshots.readSnapshot(this.db, async (tx) => {
      await this.mount.authorize(tx);
      await this.files.requireEdition(tx, this.mount.edition);
      return await read(tx);
    });
  }

  private async refuse(operation: string, path?: string): Promise<never> {
    return await Promise.reject(new PermissionError(path ?? '/', operation));
  }
}
