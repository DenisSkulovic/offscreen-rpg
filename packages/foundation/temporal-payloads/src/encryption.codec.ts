import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { Payload, PayloadCodec } from '@temporalio/common';
import type { KeyRing } from './key-ring.rules.js';
import { PayloadDecodeError } from './payload.errors.js';
import {
  decodePayload,
  encodePayload,
  metadataString,
} from './payload.mapper.js';
import { encodingKey } from './payload.types.js';

const encryptedEncoding = 'binary/encrypted';
const keyIdKey = 'encryption-key-id';

const ivBytes = 12;
const tagBytes = 16;
const text = new TextEncoder();

/** AES-256-GCM over the serialized Payload; the key id is authenticated as associated data. */
export class EncryptionCodec implements PayloadCodec {
  constructor(private readonly keyRing: KeyRing) {}

  async encode(payloads: Payload[]): Promise<Payload[]> {
    const { id, key } = this.keyRing.current;
    return await Promise.resolve(payloads).then((items) =>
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

  async decode(payloads: Payload[]): Promise<Payload[]> {
    return await Promise.resolve(payloads).then((items) =>
      items.map((payload) => {
        if (metadataString(payload, encodingKey) !== encryptedEncoding) {
          throw new PayloadDecodeError('payload is not encrypted');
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
