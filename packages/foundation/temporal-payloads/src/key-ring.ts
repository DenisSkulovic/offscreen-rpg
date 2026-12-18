import { z } from 'zod';

const keyBytes = 32;
const keyIdPattern = /^[A-Za-z0-9._-]{1,64}$/;

export interface PayloadKey {
  readonly id: string;
  readonly key: Buffer;
}

/** The current encryption key plus previous keys that remain valid for decoding (rotation). */
export class KeyRing {
  readonly current: PayloadKey;
  readonly previous: readonly PayloadKey[];
  private readonly byId = new Map<string, PayloadKey>();

  constructor(ring: { current: PayloadKey; previous?: readonly PayloadKey[] }) {
    this.current = ring.current;
    this.previous = ring.previous ?? [];
    for (const entry of [this.current, ...this.previous]) {
      if (!keyIdPattern.test(entry.id)) {
        throw new Error('Key id must be 1-64 characters of [A-Za-z0-9._-]');
      }
      if (entry.key.length !== keyBytes) {
        throw new Error(`Key ${entry.id} must be ${String(keyBytes)} bytes`);
      }
      if (this.byId.has(entry.id)) {
        throw new Error(`Duplicate key id ${entry.id}`);
      }
      this.byId.set(entry.id, entry);
    }
  }

  find(id: string): PayloadKey | undefined {
    return this.byId.get(id);
  }
}

// `PAYLOAD_CODEC_KEYS` is JSON: `{ "current": key, "previous": [key, ...] }`, each key
// `{ "id": string, "key": 32 bytes as unpadded base64url }`. KeyRing checks ids, lengths and duplicates.
const key = z.strictObject({
  id: z.string(),
  key: z.base64url().transform((value) => Buffer.from(value, 'base64url')),
});
const ring = z.strictObject({
  current: key,
  previous: z.array(key).default([]),
});

/** Reads the key ring from `PAYLOAD_CODEC_KEYS`; an error names the variable, never its value. */
export function readKeyRing(env: Record<string, string | undefined>): KeyRing {
  try {
    return new KeyRing(ring.parse(JSON.parse(env.PAYLOAD_CODEC_KEYS ?? '')));
  } catch {
    // Parse errors can quote their input, which is key material.
    throw new Error('Invalid payload key configuration: PAYLOAD_CODEC_KEYS');
  }
}
