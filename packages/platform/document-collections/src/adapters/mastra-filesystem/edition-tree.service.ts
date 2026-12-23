import {
  DirectoryNotFoundError,
  FileNotFoundError,
  IsDirectoryError,
  NotDirectoryError,
  type FileEntry,
  type FileStat,
  type ListOptions,
} from '@mastra/core/workspace';
import type { Tx } from '@offscreen/db';
import type { BodyReadService } from '../../bodies/body-read.service.js';
import type { EditionRepository } from '../../editions/edition.repository.js';
import type { EditionRef } from '../../editions/edition.types.js';
import type { EditionFileRepository } from './edition-file.repository.js';
import {
  toBasename,
  toFileEntries,
  toLogicalPath,
} from './file-entries.mapper.js';

/** One file a read returned. */
export interface ReadFile {
  readonly documentId: string;
  readonly path: string;
  readonly text: string;
}

/** The filesystem questions about one edition, answered inside an admitted transaction. */
export class EditionTreeService {
  constructor(
    private readonly files: EditionFileRepository,
    private readonly editions: Pick<EditionRepository, 'findCreatedAt'>,
    private readonly bodies: Pick<BodyReadService, 'readBody'>,
  ) {}

  async readFile(tx: Tx, ref: EditionRef, path: string): Promise<ReadFile> {
    const logical = toLogicalPath(path);
    if (logical === undefined) {
      throw new FileNotFoundError(path);
    }
    const file = await this.findFile(tx, ref, logical);
    if (file !== undefined) {
      const text = await this.bodies.readBody(
        tx,
        ref.collectionId,
        file.textId,
      );
      return { documentId: file.documentId, path: logical, text };
    }
    if (await this.isDirectory(tx, ref, logical)) {
      throw new IsDirectoryError(path);
    }
    throw new FileNotFoundError(path);
  }

  async exists(tx: Tx, ref: EditionRef, path: string): Promise<boolean> {
    const logical = toLogicalPath(path);
    if (logical === undefined) {
      return false;
    }
    if ((await this.findFile(tx, ref, logical)) !== undefined) {
      return true;
    }
    return this.isDirectory(tx, ref, logical);
  }

  async stat(tx: Tx, ref: EditionRef, path: string): Promise<FileStat> {
    const logical = toLogicalPath(path);
    if (logical === undefined) {
      throw new FileNotFoundError(path);
    }
    const file = await this.findFile(tx, ref, logical);
    if (file !== undefined) {
      const modifiedAt = new Date(file.modifiedAt);
      return {
        name: toBasename(logical),
        path: `/${logical}`,
        type: 'file',
        size: file.utf8Bytes,
        createdAt: modifiedAt,
        modifiedAt,
      };
    }
    if (!(await this.isDirectory(tx, ref, logical))) {
      throw new FileNotFoundError(path);
    }
    return this.statDirectory(tx, ref, logical);
  }

  async readDirectory(
    tx: Tx,
    ref: EditionRef,
    path: string,
    options?: ListOptions,
  ): Promise<FileEntry[]> {
    const logical = toLogicalPath(path);
    if (logical === undefined) {
      throw new DirectoryNotFoundError(path);
    }
    if ((await this.findFile(tx, ref, logical)) !== undefined) {
      throw new NotDirectoryError(path);
    }
    const rows = await this.files.listUnder(tx, ref, logical);
    if (logical !== '' && rows.length === 0) {
      throw new DirectoryNotFoundError(path);
    }
    return toFileEntries(rows, logical, options);
  }

  /** The root is never a file. */
  private async findFile(tx: Tx, ref: EditionRef, logical: string) {
    return logical === '' ? undefined : this.files.findFile(tx, ref, logical);
  }

  /** A directory exists when any document of the edition lies under it; the root always does. */
  private async isDirectory(
    tx: Tx,
    ref: EditionRef,
    logical: string,
  ): Promise<boolean> {
    return logical === '' || this.files.hasUnder(tx, ref, `${logical}/`);
  }

  private async statDirectory(
    tx: Tx,
    ref: EditionRef,
    logical: string,
  ): Promise<FileStat> {
    const stamp = new Date((await this.editions.findCreatedAt(tx, ref)) ?? 0);
    return {
      name: toBasename(logical),
      path: logical === '' ? '/' : `/${logical}`,
      type: 'directory',
      size: 0,
      createdAt: stamp,
      modifiedAt: stamp,
    };
  }
}
