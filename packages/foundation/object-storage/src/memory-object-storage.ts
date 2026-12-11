import {
  assertNotAborted,
  assertObject,
  assertObjectKey,
  assertReadLimit,
  ObjectStorageError,
  type ObjectStorage,
  type PutIfAbsentResult,
} from './object-storage.js';

/** Test double: the object storage contract in memory, plus `delete` so a test can expire an object. */
export class MemoryObjectStorage implements ObjectStorage {
  private readonly objects = new Map<string, Uint8Array>();

  putIfAbsent(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    signal?: AbortSignal,
  ): Promise<PutIfAbsentResult> {
    // Synchronous work, reported through a promise as the port requires.
    return Promise.resolve().then(() => {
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

  get(
    key: string,
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    return Promise.resolve().then(() => {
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

  delete(key: string) {
    assertObjectKey(key);
    this.objects.delete(key);
  }
}
