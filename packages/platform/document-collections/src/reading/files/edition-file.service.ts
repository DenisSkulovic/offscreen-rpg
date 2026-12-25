import {
  DirectoryNotFoundError,
  FileNotFoundError,
  IsDirectoryError,
  NotDirectoryError,
} from '@mastra/core/workspace';
import type { FileEntry, FileStat, ListOptions } from '@mastra/core/workspace';
import type { Tx } from '@offscreen/db';
import type { DocumentTextService } from '../../texts/document-text.service.js';
import type { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import type { EditionRepository } from '../../versions/edition.repository.js';
import type { EditionRef } from '../../versions/edition.types.js';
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

/**
 * One exact edition as files and directories, in the caller's transaction, which has
 * authorized the read. Refusals are the agent framework's filesystem errors.
 */
export class EditionFileService {
  constructor(
    private readonly editions: Pick<
      EditionRepository,
      'exists' | 'findCreatedAt'
    >,
    private readonly versions: Pick<
      DocumentVersionRepository,
      'findFile' | 'listUnder' | 'hasUnder'
    >,
    private readonly texts: Pick<DocumentTextService, 'readBody'>,
  ) {}

  /** A view of an edition that does not exist has no root (DC-39). */
  async requireEdition(tx: Tx, ref: EditionRef): Promise<void> {
    if (!(await this.editions.exists(tx, ref))) {
      throw new FileNotFoundError('/');
    }
  }

  async readFile(tx: Tx, ref: EditionRef, path: string): Promise<ReadFile> {
    const logical = toLogicalPath(path);
    if (logical === undefined) {
      throw new FileNotFoundError(path);
    }
    const file = await this.findFile(tx, ref, logical);
    if (file !== undefined) {
      const text = await this.texts.readBody(tx, ref.collectionId, file.textId);
      return { documentId: file.documentId, path: logical, text };
    }
    if (await this.isDirectory(tx, ref, logical)) {
      throw new IsDirectoryError(path);
    }
    throw new FileNotFoundError(path);
  }

  async fileExists(tx: Tx, ref: EditionRef, path: string): Promise<boolean> {
    const logical = toLogicalPath(path);
    if (logical === undefined) {
      return false;
    }
    if ((await this.findFile(tx, ref, logical)) !== undefined) {
      return true;
    }
    return await this.isDirectory(tx, ref, logical);
  }

  async statFile(tx: Tx, ref: EditionRef, path: string): Promise<FileStat> {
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
    return await this.statDirectory(tx, ref, logical);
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
    const rows = await this.versions.listUnder(tx, ref, logical);
    if (logical !== '' && rows.length === 0) {
      throw new DirectoryNotFoundError(path);
    }
    return toFileEntries(rows, logical, options);
  }

  /** The root is never a file. */
  private async findFile(tx: Tx, ref: EditionRef, logical: string) {
    return logical === ''
      ? undefined
      : await this.versions.findFile(tx, ref, logical);
  }

  /** A directory exists when any document of the edition lies under it; the root always does. */
  private async isDirectory(
    tx: Tx,
    ref: EditionRef,
    logical: string,
  ): Promise<boolean> {
    return await (logical === '' ||
      this.versions.hasUnder(tx, ref, `${logical}/`));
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
