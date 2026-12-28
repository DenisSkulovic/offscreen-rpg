import { createHash } from 'node:crypto';
import type { Payload, PayloadCodec } from '@temporalio/common';
import {
  maximumObjectBytes,
  ObjectStorageError,
} from '@offscreen/object-storage';
import type { ObjectStorage } from '@offscreen/object-storage';
import { parseClaim } from './claim-reference.rules.js';
import { PayloadDecodeError, PayloadTooLargeError } from './payload.errors.js';
import {
  decodePayload,
  encodePayload,
  metadataString,
} from './payload.mapper.js';
import { CLAIM_THRESHOLD_BYTES, encodingKey } from './payload.types.js';

const claimEncoding = 'offscreen/claim-v1';
const MISMATCH = 'claim check blob does not match its reference';

const text = new TextEncoder();
// Not `.` or `..`: object storage refuses the keys that they make.
const namespacePattern = /^(?!\.\.?$)[A-Za-z0-9._-]{1,128}$/;

/**
 * Moves already-encrypted payloads larger than the threshold into object storage under
 * content-addressed keys that tell nothing of a text. Storage errors propagate so the task retries.
 */
export class ClaimCheckCodec implements PayloadCodec {
  constructor(
    private readonly storage: ObjectStorage,
    private readonly namespace: string,
  ) {
    if (!namespacePattern.test(namespace)) {
      throw new Error(
        'Claim check namespace must be 1-128 characters of [A-Za-z0-9._-], not "." or ".."',
      );
    }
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
      const hash = this.hashContent(bytes);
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
          // A missing or larger object stays so; any other storage failure may pass.
          if (error instanceof ObjectStorageError) {
            if (error.code === 'missing') {
              throw new PayloadDecodeError('claim check blob is missing');
            }
            if (error.code === 'too-large') {
              throw new PayloadDecodeError(MISMATCH);
            }
          }
          throw error;
        });
      if (bytes.byteLength !== size || this.hashContent(bytes) !== sha256) {
        throw new PayloadDecodeError(MISMATCH);
      }
      out.push(decodePayload(bytes));
    }
    return out;
  }

  private keyFor(hash: string) {
    return `temporal/${this.namespace}/${hash}`;
  }

  private hashContent(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
  }
}
