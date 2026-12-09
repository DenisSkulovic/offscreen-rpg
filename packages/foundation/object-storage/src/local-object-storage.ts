import { constants, type Stats } from 'node:fs';
import {
  type FileHandle,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  stat,
  unlink,
} from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  assertByteCeiling,
  assertObjectKey,
  maximumObjectBytes,
  ObjectStorageError,
  type ObjectStorage,
  type PutIfAbsentResult,
} from './object-storage.js';

/**
 * Testing fixture: immutable bytes under a trusted temporary root directory. Not a production store.
 * `putIfAbsent` never intentionally replaces an existing final object. A signal is checked before
 * dispatch and between awaited reads; it does not interrupt a filesystem operation already in progress.
 * `exists` is fixture-only and not part of the {@link ObjectStorage} port.
 */
export class LocalObjectStorage implements ObjectStorage {
  readonly root: string;

  constructor(root: string) {
    if (!root.trim()) {
      throw new Error('Object storage root is required');
    }
    this.root = resolve(root);
  }

  async putIfAbsent(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    signal?: AbortSignal,
  ): Promise<PutIfAbsentResult> {
    requireContentType(contentType);
    if (bytes.byteLength > maximumObjectBytes) {
      throw new ObjectStorageError('too-large');
    }
    const path = this.resolveKey(key);
    throwIfAborted(signal);
    try {
      const created = await durableExclusiveWrite(path, bytes);
      return created ? 'written' : 'already-exists';
    } catch (error) {
      if (error instanceof ObjectStorageError) {
        throw error;
      }
      throw new ObjectStorageError('unavailable', { cause: error });
    }
  }

  async get(
    key: string,
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    assertByteCeiling(maxBytes);
    const path = this.resolveKey(key);
    throwIfAborted(signal);

    // 1. Resolve key and validate caller ceiling (above).
    // 2. Open final path with symlink restrictions on the final component.
    // 3. Confirm regular file type.
    // 4. Read within bounded budget.
    // 5. Map errors and release handle.
    let handle: FileHandle | undefined;
    try {
      handle = await openLocalObject(path);
      const info = await handle.stat();
      if (!info.isFile()) {
        throw new ObjectStorageError('unavailable');
      }
      return await readBoundedFile(handle, maxBytes, signal);
    } catch (error) {
      if (error instanceof ObjectStorageError) {
        throw error;
      }
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new ObjectStorageError('missing', { cause: error });
      }
      throw new ObjectStorageError('unavailable', { cause: error });
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }

  async exists(key: string): Promise<boolean> {
    const path = this.resolveKey(key);
    try {
      await stat(path);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return false;
      }
      throw new ObjectStorageError('unavailable', { cause: error });
    }
  }

  /**
   * Fixture-only emulation of a bucket lifecycle expiry rule: deletes regular files under the key
   * prefix (a directory) whose mtime is older than `ageMs`. Returns the number deleted.
   */
  async sweepOlderThan(prefix: string, ageMs: number): Promise<number> {
    const directory = this.resolveKey(prefix);
    const cutoff = Date.now() - ageMs;
    let deleted = 0;
    const walk = async (path: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(path, { withFileTypes: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return;
        }
        throw new ObjectStorageError('unavailable', { cause: error });
      }
      for (const entry of entries) {
        const child = resolve(path, entry.name);
        if (entry.isDirectory()) {
          await walk(child);
        } else if (entry.isFile() && (await stat(child)).mtimeMs < cutoff) {
          await unlink(child);
          deleted += 1;
        }
      }
    };
    await walk(directory);
    return deleted;
  }

  private resolveKey(key: string) {
    assertObjectKey(key);
    const path = resolve(this.root, ...key.split('/'));
    const fromRoot = relative(this.root, path);
    if (fromRoot.startsWith('..') || fromRoot === '') {
      throw new ObjectStorageError('invalid-key');
    }
    return path;
  }
}

const readChunkBytes = 64 * 1024;

/**
 * Open the final path without following a final-component symlink.
 * Where O_NOFOLLOW is absent, lstat and refuse a symlink or non-file first.
 * Parent-directory symlink confinement is not established here.
 */
async function openLocalObject(path: string): Promise<FileHandle> {
  const noFollow = constants.O_NOFOLLOW;
  if (typeof noFollow === 'number') {
    return open(path, constants.O_RDONLY | noFollow);
  }
  const linkInfo: Stats = await lstat(path);
  if (linkInfo.isSymbolicLink() || !linkInfo.isFile()) {
    throw new ObjectStorageError('unavailable');
  }
  return open(path, constants.O_RDONLY);
}

/**
 * Read directly into one cap-sized zeroed destination in chunks of at most 64 KiB. When the
 * destination is full, one extra byte is read into scratch space so an oversize object is
 * refused rather than truncated. A short object returns an exact-size copy.
 */
async function readBoundedFile(
  handle: FileHandle,
  maxBytes: number,
  signal: AbortSignal | undefined,
): Promise<Uint8Array> {
  const destination = new Uint8Array(maxBytes);
  let offset = 0;
  while (offset < maxBytes) {
    throwIfAborted(signal);
    const length = Math.min(readChunkBytes, maxBytes - offset);
    const { bytesRead } = await handle.read(destination, offset, length, null);
    if (bytesRead === 0) {
      return destination.slice(0, offset);
    }
    offset += bytesRead;
  }
  throwIfAborted(signal);
  const { bytesRead } = await handle.read(Buffer.alloc(1), 0, 1, null);
  if (bytesRead > 0) {
    throw new ObjectStorageError('too-large');
  }
  return destination;
}

function throwIfAborted(signal: AbortSignal | undefined) {
  if (signal?.aborted) {
    throw new ObjectStorageError('unavailable', { cause: signal.reason });
  }
}

/**
 * Write-once publish: stage exclusively, fsync staged bytes, hard-link to final name, unlink stage.
 * Check-then-write or rename-without-exclusive-create are not equivalent substitutes for this path.
 */
async function durableExclusiveWrite(path: string, bytes: Uint8Array) {
  // 1. Parent directory and unique staged path.
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.staged`;
  let handle;
  try {
    // 2. Exclusive create and write bytes.
    handle = await open(
      temporary,
      constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY,
    );
    await handle.writeFile(bytes);
    // 3. Sync staged file contents and close.
    await handle.sync();
    await handle.close();
    handle = undefined;
    try {
      // 4. Publish via exclusive hard link; 5. remove staged name.
      await link(temporary, path);
      await unlink(temporary);
      return true;
    } catch (error) {
      // 6. Destination already present vs other failure.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
      await unlink(temporary).catch(() => undefined);
      return false;
    }
  } catch (error) {
    await handle?.close().catch(() => undefined);
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}

function requireContentType(contentType: string) {
  if (!contentType.trim()) {
    throw new Error('Object content type is required');
  }
}
