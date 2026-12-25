import { ObjectStorageError } from '../object-storage.errors.js';
import {
  assertNotAborted,
  assertObject,
  assertObjectKey,
  assertReadLimit,
} from '../object-storage.rules.js';
import type {
  ObjectStorage,
  PutIfAbsentResult,
} from '../object-storage.types.js';

/** Test double: the object storage contract in memory, so a test can also expire an object with `delete`. */
export class MemoryObjectStorage implements ObjectStorage {
  private readonly objects = new Map<string, Uint8Array>();

  async putIfAbsent(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    signal?: AbortSignal,
  ): Promise<PutIfAbsentResult> {
    // Synchronous work, reported through a promise as the port requires.
    return await Promise.resolve().then(() => {
      assertObject(bytes, contentType);
      assertObjectKey(key);
      assertNotAborted(signal);
      if (this.objects.has(key)) {
        return 'already-exists';
      }
      this.objects.set(key, new Uint8Array(bytes));
      return 'written';
    });
  }

  async get(
    key: string,
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    return await Promise.resolve().then(() => {
      assertReadLimit(maxBytes);
      assertObjectKey(key);
      assertNotAborted(signal);
      const bytes = this.objects.get(key);
      if (bytes === undefined) {
        throw new ObjectStorageError('missing');
      }
      if (bytes.byteLength > maxBytes) {
        throw new ObjectStorageError('too-large');
      }
      return new Uint8Array(bytes);
    });
  }

  async delete(key: string, signal?: AbortSignal): Promise<void> {
    await Promise.resolve().then(() => {
      assertObjectKey(key);
      assertNotAborted(signal);
      this.objects.delete(key);
    });
  }
}
