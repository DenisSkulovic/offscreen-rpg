import { constants } from 'node:fs';
import {
  lstat,
  open,
  readdir,
  realpath,
  type FileHandle,
} from 'node:fs/promises';
import { join, win32 } from 'node:path';
import { ReleaseValidationError } from './release-tree.errors.js';

/** Lists contained folders and reads contained, bounded, regular files. */
export class SourceFileClient {
  canonicalPath(path: string): Promise<string> {
    return realpath(path);
  }

  /** The folders of a contained folder that holds no symbolic link, by name. */
  async listContainedFolders(dir: string): Promise<string[]> {
    if (!(await lstat(dir)).isDirectory() || (await realpath(dir)) !== dir) {
      throw new ReleaseValidationError(
        'unsafe-source-path',
        'profiles must be a contained directory',
      );
    }
    const entries = await readdir(dir, { withFileTypes: true });
    if (entries.some((entry) => entry.isSymbolicLink())) {
      throw new ReleaseValidationError(
        'unsafe-source-path',
        'profile directories must not be symbolic links',
      );
    }
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  }

  /** The folders of a folder, none when the folder itself is absent. */
  async listFoldersIfPresent(dir: string): Promise<string[]> {
    const entries = await this.entriesOrNone(dir);
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  }

  async readBoundedBytes(
    root: string,
    logicalPath: string,
    maxBytes: number,
  ): Promise<Buffer> {
    const parts = this.safeParts(logicalPath);
    const { filePath, expected } = await this.resolveContainedFile(root, parts);
    if (expected.size > maxBytes) {
      throw this.tooLarge(maxBytes);
    }

    const handle = await open(
      filePath,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const stat = await handle.stat();
      if (
        !stat.isFile() ||
        stat.dev !== expected.dev ||
        stat.ino !== expected.ino
      ) {
        throw this.unsafe();
      }
      if (stat.size > maxBytes) {
        throw this.tooLarge(maxBytes);
      }
      if (stat.size === 0) {
        throw new ReleaseValidationError('empty-file', 'file is empty');
      }
      const { buffer, length } = await this.readUpTo(handle, maxBytes);
      if (length > maxBytes) {
        throw this.tooLarge(maxBytes);
      }
      if (length !== stat.size) {
        throw new ReleaseValidationError(
          'read-error',
          'file length changed while reading',
        );
      }
      return buffer.subarray(0, length);
    } finally {
      await handle.close();
    }
  }

  private async entriesOrNone(dir: string) {
    try {
      return await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return [];
      }
      throw error;
    }
  }

  private unsafe() {
    return new ReleaseValidationError(
      'unsafe-source-path',
      'profile source must be a contained regular file',
    );
  }

  private tooLarge(maxBytes: number) {
    return new ReleaseValidationError(
      'file-too-large',
      `file exceeds ${String(maxBytes)} bytes`,
    );
  }

  private safeParts(logicalPath: string): string[] {
    const parts = logicalPath.split('/');
    if (
      logicalPath.includes('\\') ||
      logicalPath.includes('\0') ||
      win32.parse(logicalPath).root !== '' ||
      parts.some((part) => part === '' || part === '.' || part === '..')
    ) {
      throw this.unsafe();
    }
    return parts;
  }

  private async resolveContainedFile(root: string, parts: string[]) {
    if (!(await lstat(root)).isDirectory() || (await realpath(root)) !== root) {
      throw this.unsafe();
    }
    let filePath = root;
    for (const [index, part] of parts.entries()) {
      filePath = join(filePath, part);
      const metadata = await lstat(filePath);
      const isLast = index === parts.length - 1;
      if (isLast ? !metadata.isFile() : !metadata.isDirectory()) {
        throw this.unsafe();
      }
    }
    const expected = await lstat(filePath);
    if (!expected.isFile() || (await realpath(filePath)) !== filePath) {
      throw this.unsafe();
    }
    return { filePath, expected };
  }

  private async readUpTo(handle: FileHandle, maxBytes: number) {
    const buffer = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        buffer.length - offset,
        offset,
      );
      if (bytesRead === 0) {
        break;
      }
      offset += bytesRead;
    }
    return { buffer, length: offset };
  }
}
