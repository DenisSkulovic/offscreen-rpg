export const keyBytes = 32;

export interface PayloadKey {
  readonly id: string;
  readonly key: Buffer;
}

const keyIdPattern = /^[A-Za-z0-9._-]{1,64}$/;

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
        throw new Error(`Key ${entry.id} must be ${keyBytes} bytes`);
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
