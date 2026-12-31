# Redis is an operational system, not just a map

**Owns:** the choices of running Redis and what each costs. **Does not own:** when something is cached ([caching](caching.md)), or how caches work in general ([caching and performance](../../knowledge/caching-and-performance.md)).

[Redis cache-aside documentation](https://redis.io/docs/latest/develop/use-cases/cache-aside/) describes standard cache-aside access and misses. [Redis eviction documentation](https://redis.io/docs/latest/reference/eviction/) distinguishes maxmemory policies. Design should consider **what data is disposable**.

| Redis choice        | Relevant conditions                                           | Failure/operational cost                                                                 |
| ------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| allkeys-lru         | Recency-correlated hot working set                            | Approximation may evict frequently used but briefly cold keys                            |
| allkeys-lfu         | Repeated-frequency-heavy access                               | Warm-up and changing workload patterns                                                   |
| volatile policies   | Mix of keys with explicit expiry                              | Keys without TTL can block eviction eligibility                                          |
| noeviction          | Cache should refuse new keys when full                        | Writes fail; ensure fallback and alert                                                   |
| TTL and expiration  | Bound the lifetime of cached representations                  | Expiration is not eviction; mass expiry amplifies misses                                 |
| Persistence/AOF/RDB | Redis holds recoverable-but-valued data beyond ordinary cache | Durability/restore/perf configuration; don't accidentally turn cache into sole authority |
| Shared instance     | Fewer services for small project                              | Resource interference between cache, sessions, rate limits or queue state                |

**Key distinction:** maxmemory is not a physical guarantee that process RSS, replication buffers or allocator overhead stay below the host limit. A “free memory” dashboard may be misleading. Check key counts, sizes, hot keys, fragmentation, evictions/expiration, latency and fallback cost.

An extra cache increases remote traffic on every miss/hit and introduces new credentials, version/serialization concerns, connection pools and monitoring. Use it where the [caching rule](caching.md) calls for it.
