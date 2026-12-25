/**
 * Opaque, immutable byte objects under caller-chosen keys. Callers own what the bytes mean, how
 * keys are named and how long objects live. The input rules below are shared by every storage.
 */

/** `written` means this call created the object; `already-exists` says neither who wrote it nor whether its bytes match. */
export type PutIfAbsentResult = 'written' | 'already-exists';

export interface ObjectStorage {
  /** Creates the object only when absent. Never overwrites. */
  readonly putIfAbsent: (
    key: string,
    bytes: Uint8Array,
    contentType: string,
    signal?: AbortSignal,
  ) => Promise<PutIfAbsentResult>;
  /** Reads the whole object; `maxBytes` is at most {@link maximumObjectBytes}. */
  readonly get: (
    key: string,
    maxBytes: number,
    signal?: AbortSignal,
  ) => Promise<Uint8Array>;
  /** Removes the object; a key with no object also succeeds. */
  readonly delete: (key: string, signal?: AbortSignal) => Promise<void>;
}

/** Object storage that owns its SDK client; the host calls `destroy()` when it stops. */
export type OwnedObjectStorage = ObjectStorage & {
  readonly destroy: () => void;
};

/** Hard ceiling for one object, on write and on read (32 MiB). */
export const maximumObjectBytes = 32 * 1024 * 1024;
