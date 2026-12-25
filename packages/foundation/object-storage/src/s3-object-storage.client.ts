import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import type { S3Client } from '@aws-sdk/client-s3';
import { CallDeadline } from './call-deadline.state.js';
import { ObjectBody } from './object-body.state.js';
import { ObjectStorageError } from './object-storage.errors.js';
import {
  assertNotAborted,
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

/**
 * Immutable bytes in one S3-compatible bucket. Three operations only: conditional create, bounded read and delete.
 * A successful conditional PUT is the only claim made about the remote object; a lost or aborted
 * response is `unavailable`, never proof of non-commit. Callers reconcile by reading the stable key.
 */
export class S3ObjectStorage implements OwnedObjectStorage {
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
    const storedKey = toStoredKey(key, this.prefix);
    assertNotAborted(signal);
    const deadline = new CallDeadline(signal);
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: storedKey,
          Body: bytes,
          ContentType: contentType,
          IfNoneMatch: '*',
        }),
        { abortSignal: deadline.signal },
      );
      assertNotAborted(deadline.signal);
      return 'written';
    } catch (error) {
      if (error instanceof ObjectStorageError) {
        throw error;
      }
      if (!deadline.signal.aborted && httpStatus(error) === 412) {
        return 'already-exists';
      }
      throw new ObjectStorageError('unavailable', { cause: error });
    } finally {
      deadline.clear();
    }
  }

  async get(
    key: string,
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    assertReadLimit(maxBytes);
    const storedKey = toStoredKey(key, this.prefix);
    assertNotAborted(signal);
    const deadline = new CallDeadline(signal);
    try {
      let response;
      try {
        response = await this.client.send(
          new GetObjectCommand({ Bucket: this.bucket, Key: storedKey }),
          { abortSignal: deadline.signal },
        );
      } catch (error) {
        if (!deadline.signal.aborted && isNoSuchKey(error)) {
          throw new ObjectStorageError('missing', { cause: error });
        }
        throw new ObjectStorageError('unavailable', { cause: error });
      }
      return await ObjectBody.read(response, maxBytes, deadline.signal);
    } catch (error) {
      if (error instanceof ObjectStorageError) {
        throw error;
      }
      throw new ObjectStorageError('unavailable', { cause: error });
    } finally {
      deadline.clear();
    }
  }

  async delete(key: string, signal?: AbortSignal): Promise<void> {
    const storedKey = toStoredKey(key, this.prefix);
    assertNotAborted(signal);
    const deadline = new CallDeadline(signal);
    try {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: storedKey }),
        { abortSignal: deadline.signal },
      );
      assertNotAborted(deadline.signal);
    } catch (error) {
      if (error instanceof ObjectStorageError) {
        throw error;
      }
      throw new ObjectStorageError('unavailable', { cause: error });
    } finally {
      deadline.clear();
    }
  }

  /** Closes the SDK client's open connections. */
  destroy(): void {
    this.client.destroy();
  }
}
