import { z } from 'zod';

export interface PayloadKey {
  readonly id: string;
  readonly key: Buffer;
}

// `PAYLOAD_CODEC_KEYS` is JSON: `{ "current": key, "previous": [key, ...] }`, each key
// `{ "id": string, "key": 32 bytes as unpadded base64url }`. `KeyRing` checks ids, lengths and duplicates.
const key = z.strictObject({
  id: z.string(),
  key: z.base64url().transform((value) => Buffer.from(value, 'base64url')),
});
export const keyRingSchema = z.strictObject({
  current: key,
  previous: z.array(key).default([]),
});
