import type { S3ObjectStorage } from '../../src/s3-object-storage.client.js';

export interface Target {
  readonly key?: string;
  readonly signal?: AbortSignal;
}

export const ONE_BYTE = new Uint8Array(1);

/** One call of each operation. */
export const CALLS = {
  get: async (storage: S3ObjectStorage, { key = 'a', signal }: Target = {}) =>
    await storage.get(key, 8, signal),
  putIfAbsent: async (
    storage: S3ObjectStorage,
    { key = 'a', signal }: Target = {},
  ) => await storage.putIfAbsent(key, ONE_BYTE, 'text/plain', signal),
  delete: async (
    storage: S3ObjectStorage,
    { key = 'a', signal }: Target = {},
  ) => {
    await storage.delete(key, signal);
  },
};

export const OPERATIONS = [
  { operation: 'get' },
  { operation: 'putIfAbsent' },
  { operation: 'delete' },
] as const;
