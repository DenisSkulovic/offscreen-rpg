import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import type { S3Client } from '@aws-sdk/client-s3';
import { ObjectBody } from './object-body.state.js';
import { ObjectStorageError } from './object-storage.errors.js';
import {
  assertObject,
  assertReadLimit,
  assertStorageNames,
  toStoredKey,
} from './object-storage.rules.js';
import type {
  OwnedObjectStorage,
  PutIfAbsentResult,
} from './object-storage.types.js';
import { httpStatus, isNoSuchKey } from './s3-error.rules.js';
import { StorageCalls } from './storage-call.client.js';

/**
 * Immutable bytes in one S3-compatible bucket. Three operations: conditional create, bounded read and delete.
 * A successful conditional PUT is the only claim made about the remote object; a lost or aborted
 * response is `unavailable`, never proof of non-commit. Callers reconcile by reading the stable key.
 */
export class S3ObjectStorage implements OwnedObjectStorage {
  private readonly calls = new StorageCalls();

  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
    private readonly prefix?: string,
  ) {
    assertStorageNames(bucket, prefix);
  }

  async putIfAbsent(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    signal?: AbortSignal,
  ): Promise<PutIfAbsentResult> {
    assertObject(bytes, contentType);
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: toStoredKey(key, this.prefix),
      Body: bytes,
      ContentType: contentType,
      IfNoneMatch: '*',
    });
    return await this.calls.run('put', signal, async (abortSignal) => {
      try {
        await this.client.send(command, { abortSignal });
        return 'written';
      } catch (error) {
        if (httpStatus(error) === 412) {
          return 'already-exists';
        }
        throw error;
      }
    });
  }

  async get(
    key: string,
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    assertReadLimit(maxBytes);
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: toStoredKey(key, this.prefix),
    });
    return await this.calls.run('get', signal, async (abortSignal) => {
      try {
        const response = await this.client.send(command, { abortSignal });
        return await ObjectBody.read(response, maxBytes, abortSignal);
      } catch (error) {
        if (!abortSignal.aborted && isNoSuchKey(error)) {
          throw new ObjectStorageError('missing', { cause: error });
        }
        throw error;
      }
    });
  }

  async delete(key: string, signal?: AbortSignal): Promise<void> {
    const command = new DeleteObjectCommand({
      Bucket: this.bucket,
      Key: toStoredKey(key, this.prefix),
    });
    await this.calls.run('delete', signal, async (abortSignal) => {
      await this.client.send(command, { abortSignal });
    });
  }

  /** Closes the SDK client's open connections. */
  destroy(): void {
    this.client.destroy();
  }
}
