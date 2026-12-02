import { LRUCache } from 'lru-cache';

/** Accounting estimate per entry, not measured V8 heap usage. */
const ENTRY_OVERHEAD_BYTES = 128;

function isValidatedWeight(weight: number): boolean {
  return Number.isSafeInteger(weight) && weight >= 0;
}

function entryByteCost(weight: number): number {
  return weight + ENTRY_OVERHEAD_BYTES;
}

function assertNonnegativeSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a nonnegative safe integer`);
  }
}

type GetIfOutcome<T> =
  | { kind: 'missing' }
  | { kind: 'rejected' }
  | { kind: 'hit'; value: T };

export type WeightedLruHandle<T> = {
  get(key: string): T | undefined;
  getIf(key: string, predicate: (value: T) => boolean): GetIfOutcome<T>;
  peek(key: string): T | undefined;
  set(key: string, value: T): boolean;
  delete(key: string): void;
  clear(): void;
  forEach(fn: (value: T, key: string) => void): void;
};

type WeightedRecord<T> = {
  value: T;
  cost: number;
};

/**
 * Weighted LRU backed by {@link https://www.npmjs.com/package/lru-cache | lru-cache} for
 * eviction; rejected predicate reads remove the entry. Oversized weights fail before evicting
 * neighbors or replacing existing values.
 */
export function createWeightedLruHandle<T>(options: {
  maxBytes: number;
  maxEntries: number;
  weight: (value: T) => number;
  copy: (value: T) => T;
}): WeightedLruHandle<T> {
  const { maxBytes, maxEntries, weight, copy } = options;
  assertNonnegativeSafeInteger(maxBytes, 'maxBytes');
  assertNonnegativeSafeInteger(maxEntries, 'maxEntries');

  const effectiveMaxEntries = Math.min(
    maxEntries,
    Math.floor(maxBytes / ENTRY_OVERHEAD_BYTES),
  );
  const canAdmit = effectiveMaxEntries > 0;

  const cache = new LRUCache<string, WeightedRecord<T>>({
    max: canAdmit ? effectiveMaxEntries : 1,
    maxSize: maxBytes,
    sizeCalculation: (record) => record.cost,
  });

  const getIf = (
    key: string,
    predicate: (value: T) => boolean,
  ): GetIfOutcome<T> => {
    const record = cache.peek(key);
    if (record === undefined) {
      return { kind: 'missing' };
    }
    if (!predicate(record.value)) {
      cache.delete(key);
      return { kind: 'rejected' };
    }
    cache.get(key);
    return { kind: 'hit', value: copy(record.value) };
  };

  return {
    get(key: string): T | undefined {
      const outcome = getIf(key, () => true);
      return outcome.kind === 'hit' ? outcome.value : undefined;
    },

    getIf,

    peek(key: string): T | undefined {
      const record = cache.peek(key);
      if (record === undefined) {
        return undefined;
      }
      return copy(record.value);
    },

    set(key: string, value: T): boolean {
      if (!canAdmit) {
        return false;
      }
      const w = weight(value);
      if (!isValidatedWeight(w)) {
        return false;
      }
      const cost = entryByteCost(w);
      if (cost > maxBytes) {
        return false;
      }
      const stored = copy(value);
      cache.set(key, { value: stored, cost });
      return cache.has(key);
    },

    delete(key: string): void {
      cache.delete(key);
    },

    clear(): void {
      cache.clear();
    },

    forEach(fn: (value: T, key: string) => void): void {
      cache.rforEach((record, key) => {
        fn(record.value, key);
      });
    },
  };
}

export function createWeightedLru<T>(options: {
  maxBytes: number;
  maxEntries: number;
  weight: (value: T) => number;
  copy: (value: T) => T;
}): {
  get(key: string): T | undefined;
  set(key: string, value: T): boolean;
  delete(key: string): void;
  clear(): void;
} {
  const handle = createWeightedLruHandle(options);
  return {
    get: (key) => handle.get(key),
    set: (key, value) => handle.set(key, value),
    delete: (key) => handle.delete(key),
    clear: () => handle.clear(),
  };
}

export { ENTRY_OVERHEAD_BYTES };