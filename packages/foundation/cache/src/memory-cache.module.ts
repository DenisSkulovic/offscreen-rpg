import { MemoryCacheService } from './memory-cache.service.js';
import type { MemoryCacheOptions } from './memory-cache.service.js';

export type MemoryCache<Value extends object> = MemoryCacheService<Value>;

/**
 * An empty cache in this process's memory. Call after telemetry has started: a meter taken
 * earlier stays a no-op, which is also what it is with telemetry off.
 */
export function createMemoryCache<Value extends object>(
  options: MemoryCacheOptions,
): MemoryCache<Value> {
  return new MemoryCacheService<Value>(options);
}
