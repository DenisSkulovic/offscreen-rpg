import { createHash } from 'node:crypto';
import {
  ApplicationFailure,
  type Payload,
  type PayloadCodec,
} from '@temporalio/common';
import {
  maximumObjectBytes,
  ObjectStorageError,
  type ObjectStorage,
} from '@offscreen/object-storage';
import {
  decodePayload,
  encodePayload,
  encodingKey,
  metadataString,
  PayloadDecodeError,
} from './codec.js';
import { fieldOf } from './field.js';

/** Encrypted payloads larger than this are stored in object storage. */
export const CLAIM_THRESHOLD_BYTES = 131_072;

const claimEncoding = 'offscreen/claim-v1';

const text = new TextEncoder();
const namespacePattern = /^[A-Za-z0-9._-]{1,128}$/;
const sha256Pattern = /^[0-9a-f]{64}$/;

export class PayloadTooLargeError extends ApplicationFailure {
  constructor() {
    super(
      'Payload exceeds the object storage ceiling',
      'PayloadTooLargeError',
      true,
    );
  }
}

export interface ClaimCheckOptions {
  storage: ObjectStorage;
  namespace: string;
}

const sha256Hex = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');

/**
 * Moves already-encrypted payloads larger than the threshold into object storage under
 * content-addressed, story-free keys. Storage errors propagate so the task retries.
 */
export class ClaimCheckCodec implements PayloadCodec {
  private readonly storage: ObjectStorage;
  private readonly namespace: string;

  constructor(options: ClaimCheckOptions) {
    if (!namespacePattern.test(options.namespace)) {
      throw new Error(
        'Claim check namespace must be 1-128 characters of [A-Za-z0-9._-]',
      );
    }
    this.storage = options.storage;
    this.namespace = options.namespace;
  }

  private keyFor(hash: string) {
    return `temporal/${this.namespace}/${hash}`;
  }

  async encode(payloads: Payload[]): Promise<Payload[]> {
    const out: Payload[] = [];
    for (const payload of payloads) {
      const bytes = encodePayload(payload);
      if (bytes.byteLength <= CLAIM_THRESHOLD_BYTES) {
        out.push(payload);
        continue;
      }
      if (bytes.byteLength > maximumObjectBytes) {
        throw new PayloadTooLargeError();
      }
      const hash = sha256Hex(bytes);
      // `already-exists` is acceptable: the key is the content hash.
      await this.storage.putIfAbsent(
        this.keyFor(hash),
        bytes,
        'application/octet-stream',
      );
      out.push({
        metadata: { [encodingKey]: text.encode(claimEncoding) },
        data: text.encode(
          JSON.stringify({ sha256: hash, size: bytes.byteLength }),
        ),
      });
    }
    return out;
  }

  async decode(payloads: Payload[]): Promise<Payload[]> {
    const out: Payload[] = [];
    for (const payload of payloads) {
      if (metadataString(payload, encodingKey) !== claimEncoding) {
        out.push(payload);
        continue;
      }
      const { sha256, size } = parseClaim(payload.data);
      const bytes = await this.storage
        .get(this.keyFor(sha256), size)
        .catch((error: unknown) => {
          // A missing object never comes back; any other storage failure may.
          if (error instanceof ObjectStorageError && error.code === 'missing') {
            throw new PayloadDecodeError('claim check blob is missing');
          }
          throw error;
        });
      if (bytes.byteLength !== size || sha256Hex(bytes) !== sha256) {
        throw new PayloadDecodeError(
          'claim check blob does not match its reference',
        );
      }
      out.push(decodePayload(bytes));
    }
    return out;
  }
}

function parseClaim(data: Uint8Array | null | undefined): {
  sha256: string;
  size: number;
} {
  try {
    const claim: unknown = JSON.parse(Buffer.from(data ?? []).toString('utf8'));
    const sha256 = fieldOf(claim, 'sha256');
    const size = fieldOf(claim, 'size');
    if (
      typeof sha256 === 'string' &&
      sha256Pattern.test(sha256) &&
      typeof size === 'number' &&
      Number.isSafeInteger(size) &&
      size > 0 &&
      size <= maximumObjectBytes
    ) {
      return { sha256, size };
    }
  } catch {
    // fall through to the sanitized error
  }
  throw new PayloadDecodeError('malformed claim reference');
}
