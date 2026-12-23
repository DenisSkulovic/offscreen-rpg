import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { CallDeadline } from './call-deadline.state.js';
import { ObjectBody } from './object-body.state.js';
import { ObjectStorageError } from './object-storage.errors.js';
import {
  assertNotAborted,
  assertObject,
  assertObjectKey,
  assertReadLimit,
  isObjectKey,
} from './object-storage.rules.js';
import type {
  OwnedObjectStorage,
  PutIfAbsentResult,
} from './object-storage.types.js';
import { httpStatus, isNoSuchKey } from './s3-error.rules.js';

const maximumStoredKeyBytes = 1024;
/** Amazon S3 general purpose bucket naming: 3 to 63 lowercase letters, digits, `.` and `-`. */
const bucketName = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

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
    if (!bucketName.test(bucket)) {
      throw new TypeError('S3 object storage bucket name is invalid');
    }
    if (prefix !== undefined && !isObjectKey(prefix)) {
      throw new TypeError('S3 object storage prefix is invalid');
    }
  }

  async putIfAbsent(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    signal?: AbortSignal,
  ): Promise<PutIfAbsentResult> {
    assertObject(bytes, contentType);
    const storedKey = this.storageKey(key);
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
    const storedKey = this.storageKey(key);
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
    const storedKey = this.storageKey(key);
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

  private storageKey(key: string) {
    assertObjectKey(key);
    const stored = this.prefix === undefined ? key : `${this.prefix}/${key}`;
    if (Buffer.byteLength(stored, 'utf8') > maximumStoredKeyBytes) {
      throw new ObjectStorageError('invalid-key');
    }
    return stored;
  }
}
