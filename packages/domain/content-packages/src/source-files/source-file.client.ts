import { constants, type Stats } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  assertRelativeWithinRoot,
  parseLogicalPath,
  rejectPath,
} from './source-path.rules.js';

type FileFacts = Pick<
  Stats,
  'isFile' | 'isDirectory' | 'isSymbolicLink' | 'size' | 'dev' | 'ino'
>;

interface OpenFile {
  stat(): Promise<FileFacts>;
  read(
    buffer: Buffer,
    offset: number,
    length: number,
    position: number,
  ): Promise<{ readonly bytesRead: number }>;
  close(): Promise<void>;
}

/** What is used of the file system. */
export interface FileSystem {
  lstat(path: string): Promise<FileFacts>;
  realpath(path: string): Promise<string>;
  open(path: string, flags: number): Promise<OpenFile>;
}

/** Bounded reads of regular files inside a source directory, without following links. */
export class SourceFileClient {
  constructor(private readonly files: FileSystem = { lstat, open, realpath }) {}

  async readFile(
    root: string,
    logicalPath: string,
    maximumBytes: number,
  ): Promise<Buffer> {
    if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 0) {
      rejectPath(logicalPath, 'byte limit is invalid');
    }

    const components = parseLogicalPath(logicalPath);
    const candidate = resolve(root, ...components);
    assertRelativeWithinRoot(root, candidate, logicalPath);

    const found = await this.walkToFile(root, components, logicalPath);
    await this.requireCanonical(root, candidate, logicalPath);
    this.requireWithinLimit(found, maximumBytes, logicalPath);

    const handle = await this.files.open(candidate, this.readOpenFlags());
    try {
      const opened = await this.requireSameFile(handle, found, logicalPath);
      this.requireWithinLimit(opened, maximumBytes, logicalPath);
      return await this.readWhole(handle, opened.size, logicalPath);
    } finally {
      await handle.close();
    }
  }

  private async walkToFile(
    root: string,
    components: readonly string[],
    logicalPath: string,
  ): Promise<FileFacts> {
    let current = root;
    let finalMetadata: FileFacts | undefined;
    for (const [index, component] of components.entries()) {
      const next = resolve(current, component);
      const metadata = await this.files.lstat(next);
      if (metadata.isSymbolicLink()) {
        rejectPath(logicalPath, 'rejects symbolic link');
      }
      const isFinal = index === components.length - 1;
      if (isFinal) {
        if (!metadata.isFile()) {
          rejectPath(logicalPath, 'requires a regular file');
        }
        finalMetadata = metadata;
      } else if (!metadata.isDirectory()) {
        rejectPath(logicalPath, 'requires intermediate directories');
      }
      current = next;
    }

    if (!finalMetadata) {
      rejectPath(logicalPath, 'requires a regular file');
    }
    return finalMetadata;
  }

  private async requireCanonical(
    root: string,
    candidate: string,
    logicalPath: string,
  ): Promise<void> {
    const canonical = await this.files.realpath(candidate);
    if (canonical !== candidate) {
      rejectPath(logicalPath, 'path escapes source directory');
    }
    assertRelativeWithinRoot(root, canonical, logicalPath);
  }

  private requireWithinLimit(
    { size }: FileFacts,
    maximumBytes: number,
    logicalPath: string,
  ): void {
    if (size > maximumBytes) {
      rejectPath(logicalPath, `exceeds byte limit of ${String(maximumBytes)}`);
    }
  }

  private readOpenFlags(): number {
    let flags = constants.O_RDONLY;
    if (typeof constants.O_NOFOLLOW === 'number') {
      flags |= constants.O_NOFOLLOW;
    }
    if (typeof constants.O_NONBLOCK === 'number') {
      flags |= constants.O_NONBLOCK;
    }
    return flags;
  }

  private async requireSameFile(
    handle: OpenFile,
    found: FileFacts,
    logicalPath: string,
  ): Promise<FileFacts> {
    const opened = await handle.stat();
    if (!opened.isFile()) {
      rejectPath(logicalPath, 'requires a regular file');
    }
    if (opened.dev !== found.dev || opened.ino !== found.ino) {
      rejectPath(logicalPath, 'file identity changed');
    }
    return opened;
  }

  /** One byte past the opened size detects a file that grew after it was opened. */
  private async readWhole(
    handle: OpenFile,
    size: number,
    logicalPath: string,
  ): Promise<Buffer> {
    const buffer = Buffer.alloc(size + 1);
    let offset = 0;
    while (offset < buffer.byteLength) {
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        buffer.byteLength - offset,
        offset,
      );
      if (bytesRead === 0) {
        break;
      }
      offset += bytesRead;
    }
    if (offset !== size) {
      rejectPath(logicalPath, 'changed size while reading');
    }
    return buffer.subarray(0, offset);
  }
}
