# `@offscreen/cache` — foundation read-cache

Optional read acceleration for deployable apps. This package does **not** own authoritative game or SQL state, invalidation policy, or domain schemas. It provides typed storage, codecs, resilience helpers, and an optional Redis adapter. [Persistence and caching](../../../docs/technical/platform/persistence-and-caching.md#redis-boundary) owns product behavior.

## Public entry points (six)

| Export | Import | Role |
| --- | --- | --- |
| `.` | `@offscreen/cache` | `createCacheAdapter`, `buildCacheAdapterFromConnection`, adapter types |
| `./core` | `@offscreen/cache/core` | `CacheStore`, keys, policy, telemetry, `createDisabledStore`, `createFakeStore` |
| `./codecs` | `@offscreen/cache/codecs` | JSON and bytes codecs |
| `./memory` | `@offscreen/cache/memory` | In-process store, weighted LRU, `createTieredStore` |
| `./redis` | `@offscreen/cache/redis` | `createRedisStore` and Redis transport helpers |
| `./strategies` | `@offscreen/cache/strategies` | `bindCache`, `createSingleFlight`, origin bulkhead |

## Source layout

```
src/
  core/          Contract, keys, policy, telemetry, disabled/fake stores
  codecs/        JSON and bytes codecs
  memory/        Weighted LRU ([lru-cache](https://www.npmjs.com/package/lru-cache) eviction), memory store, tiered composition
  resilience/    Single-flight coalescing, origin bulkhead
  strategies/    Cache-aside bindCache
  redis/         Adapter composition, connection, store, envelope, executor
  index.ts       Reexports root adapter from redis/cache-adapter.ts
```

Production TypeScript compiles to `dist/` (`rootDir: src`). **No tests live under `src/`.**

## Core concepts

- **`CacheStore`** — byte-oriented get/set with hit, miss, and bypass outcomes. Bypass means “could not answer,” not “data absent at origin.”
- **Cache-aside** — `bindCache` reads the store, loads from origin on miss, and optionally populates after a successful load. Population rules depend on consistency mode (expiring skips writes today).
- **Implementations** — disabled (always bypass), in-memory LRU (byte-weighted eviction via pinned `lru-cache`), tiered L1+L2, Redis envelope store. Redis is optional; misses and bypasses must not change authority elsewhere.

## Walkthrough: `getOrLoad`

```mermaid
sequenceDiagram
  participant Caller
  participant bindCache
  participant SingleFlight
  participant Store
  participant Origin

  Caller->>bindCache: getOrLoad(identity, load)
  bindCache->>bindCache: makeCacheKey(identity)
  bindCache->>SingleFlight: run(key, work)
  SingleFlight->>Store: get(key)
  alt hit
    Store-->>SingleFlight: hit + bytes
    SingleFlight-->>Caller: decoded value
  else miss/bypass
    SingleFlight->>Origin: bulkhead.run(load)
    Origin-->>SingleFlight: value + observed identity
    SingleFlight->>Store: set under observed identity (if allowed)
    SingleFlight-->>Caller: authoritative value
  end
```

## Walkthrough: Redis command execution

```mermaid
sequenceDiagram
  participant Store as redis-store
  participant Exec as command-executor
  participant Conn as redis-connection
  participant SDK as Redis SDK

  Store->>Exec: execute(dispatch)
  Exec->>Conn: admitsTraffic?
  Exec->>Exec: breaker.admit, capacity check
  Exec->>SDK: dispatch(signal)
  Note over Exec,SDK: Slot held until SDK settles,<br/>not when caller timeout fires
  SDK-->>Exec: result
  Exec-->>Store: ok or bypass
```

## Recommended reading order

1. `core/cache-store.ts`, `core/cache-key.ts`, `core/cache-policy.ts`
2. `codecs/*`
3. `memory/weighted-lru.ts`, `memory/memory-store.ts`, `memory/tiered-store.ts`
4. `resilience/single-flight.ts`, `resilience/bulkhead.ts`
5. `strategies/bind-cache.ts`
6. `redis/cache-adapter.ts`, `redis/redis-connection.ts`, `redis/command-executor.ts`, `redis/redis-store.ts`, `redis/envelope.ts`

## Invariants (correctness and protection)

- Cache is acceleration only; origin/SQL remains authoritative.
- Absolute `expiresAtMs` is preserved on copy and tier promotion (no implicit TTL extension).
- Single-flight: aborting one waiter does not cancel the shared loader; invalidation drops the key mapping but retains generation capacity until settlement.
- Redis: outstanding-command slots release on SDK settlement; racing caller timeout must not release early.
- Telemetry and incident callbacks must not throw into cache control flow.

## Tests and verification limits

| Layer | Location | Scope |
| --- | --- | --- |
| Unit | `test/unit/**` | 17 TypeScript files, **110** scenarios (fakes/injected clients) |
| Build | `pnpm --filter @offscreen/cache test` | `tsc` prod + `build/cache-tests/` + `node --test` |
| Distributed | `test/distributed/harness.mjs` | Historical harness; live Redis proof owned by verification tooling |

Package tests do **not** prove live Redis, SQL-origin story snapshots, or cross-replica single-flight. Do not infer production PASS from unit tests alone.