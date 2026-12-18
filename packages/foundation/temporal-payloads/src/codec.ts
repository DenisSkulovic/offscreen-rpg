import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import {
  ApplicationFailure,
  type Payload,
  type PayloadCodec,
} from '@temporalio/common';
import proto from '@temporalio/proto';
import type { KeyRing } from './key-ring.js';

const encryptedEncoding = 'binary/encrypted';
export const encodingKey = 'encoding';
const keyIdKey = 'encryption-key-id';

const ivBytes = 12;
const tagBytes = 16;
const text = new TextEncoder();
const PayloadMessage = proto.temporal.api.common.v1.Payload;

/** Non-retryable decode failure. The message never carries payload content or key material. */
export class PayloadDecodeError extends ApplicationFailure {
  constructor(reason: string, cause?: unknown) {
    super(
      `Payload decode failed: ${reason}`,
      'PayloadDecodeError',
      true,
      [],
      cause instanceof Error ? cause : undefined,
    );
  }
}

export function encodePayload(payload: Payload): Uint8Array {
  return PayloadMessage.encode(payload).finish();
}

export function decodePayload(bytes: Uint8Array): Payload {
  return PayloadMessage.decode(bytes);
}

export function metadataString(
  payload: Payload,
  key: string,
): string | undefined {
  const value = payload.metadata?.[key];
  return value ? Buffer.from(value).toString('utf8') : undefined;
}

/** AES-256-GCM over the serialized Payload; the key id is authenticated as associated data. */
export class EncryptionCodec implements PayloadCodec {
  constructor(private readonly keyRing: KeyRing) {}

  encode(payloads: Payload[]): Promise<Payload[]> {
    const { id, key } = this.keyRing.current;
    return Promise.resolve(payloads).then((items) =>
      items.map((payload) => {
        const iv = randomBytes(ivBytes);
        const cipher = createCipheriv('aes-256-gcm', key, iv);
        cipher.setAAD(Buffer.from(id, 'utf8'));
        const sealed = Buffer.concat([
          cipher.update(encodePayload(payload)),
          cipher.final(),
        ]);
        return {
          metadata: {
            [encodingKey]: text.encode(encryptedEncoding),
            [keyIdKey]: text.encode(id),
          },
          data: Buffer.concat([iv, sealed, cipher.getAuthTag()]),
        };
      }),
    );
  }

  decode(payloads: Payload[]): Promise<Payload[]> {
    return Promise.resolve(payloads).then((items) =>
      items.map((payload) => {
        if (metadataString(payload, encodingKey) !== encryptedEncoding) {
          return payload;
        }
        const keyId = metadataString(payload, keyIdKey);
        const entry =
          keyId === undefined ? undefined : this.keyRing.find(keyId);
        const data = payload.data;
        if (!entry || !data || data.length < ivBytes + tagBytes) {
          throw new PayloadDecodeError('unknown key or malformed payload');
        }
        try {
          const decipher = createDecipheriv(
            'aes-256-gcm',
            entry.key,
            data.subarray(0, ivBytes),
          );
          decipher.setAAD(Buffer.from(entry.id, 'utf8'));
          decipher.setAuthTag(data.subarray(data.length - tagBytes));
          const plain = Buffer.concat([
            decipher.update(data.subarray(ivBytes, data.length - tagBytes)),
            decipher.final(),
          ]);
          return decodePayload(plain);
        } catch (error) {
          throw new PayloadDecodeError('authentication failed', error);
        }
      }),
    );
  }
}
