# Cache: optional Redis projection adapter

`@offscreen/cache` is a **foundation** workspace for optional read-cache acceleration. It is a performance dependency, not a new authority for story state, choices, billing or time. [Persistence and caching](../../../docs/technical/platform/persistence-and-caching.md#redis-boundary) owns the intended behavior. One typed `CacheStore` contract spans in-process memory, optional Redis, cache-aside strategies, codecs and resilience helpers. Deployable composition roots own runtime configuration, lifetime, diagnostics and shutdown.

## Public import paths

| Export | Import | Purpose |
| --- | --- | --- |
| `.` | `@offscreen/cache` | Redis connection adapter: `createCacheAdapter`, `buildCacheAdapterFromConnection`, adapter types |
| `./core` | `@offscreen/cache/core` | Typed `CacheStore`, policy, keys, telemetry, `createDisabledStore`, `createFakeStore` |
| `./codecs` | `@offscreen/cache/codecs` | JSON and bytes codecs |
| `./redis` | `@offscreen/cache/redis` | `createRedisStore` (v1 byte envelope) |
| `./strategies` | `@offscreen/cache/strategies` | `bindCache`, `createSingleFlight`, `CacheOverloadError`, `SingleFlight` |
| `./memory` | `@offscreen/cache/memory` | Weighted in-process store and tier composition (`createTieredStore`) |

Package `exports` keys and emitted `dist/` paths match these six subpaths. VER07/VER08 and other consumers keep these public import contracts.

## Implementation owners (navigation)

| Concern | Owner modules |
| --- | --- |
| Root adapter barrel | [`src/index.ts`](src/index.ts) reexports from [`src/cache-adapter.ts`](src/cache-adapter.ts) |
| Redis connection adapter | [`src/cache-adapter.ts`](src/cache-adapter.ts), [`src/redis/adapter-commands.ts`](src/redis/adapter-commands.ts), [`src/redis/redis-connection.ts`](src/redis/redis-connection.ts) |
| Redis byte store | [`src/redis/redis-store.ts`](src/redis/redis-store.ts), [`envelope.ts`](src/redis/envelope.ts), [`command-executor.ts`](src/redis/command-executor.ts), [`redis-circuit-breaker.ts`](src/redis/redis-circuit-breaker.ts); public reexport via [`src/redis/`](src/redis/) |
| Cache-aside `bindCache` | [`src/cache-aside/bind-cache.ts`](src/cache-aside/bind-cache.ts); reexported via [`src/strategies/`](src/strategies/) |
| Local single-flight (process-local coalescing, not distributed locks) | [`src/resilience/single-flight.ts`](src/resilience/single-flight.ts) |
| Origin bulkhead | [`src/resilience/bulkhead.ts`](src/resilience/bulkhead.ts) |
| Disabled store (production bypass) | [`src/core/disabled-store.ts`](src/core/disabled-store.ts) |
| Test fakes | [`src/core/test-stores.ts`](src/core/test-stores.ts) (`createFakeStore`; compatibility reexport of `createDisabledStore`) |
| Weighted LRU | [`src/memory/weighted-lru.ts`](src/memory/weighted-lru.ts) |
| Memory store | [`src/memory/memory-store.ts`](src/memory/memory-store.ts) |
| Tiered store | [`src/memory/tiered-store.ts`](src/memory/tiered-store.ts); reexported via [`src/memory/`](src/memory/) |

## Source and tests

Production TypeScript lives under `src/` and compiles to `dist/` via `tsc` (`rootDir: src`). Unit tests live under `test/unit/` by responsibility and compile separately to `build/cache-tests/` via `tsconfig.test.json` so production builds never emit test sources.

| Responsibility | Test files |
| --- | --- |
| Core keys, policy, store fakes | `test/unit/core/cache-key.test.ts`, `cache-policy.test.ts`, `stores.test.ts` |
| Codecs | `test/unit/codecs/codecs.test.ts` |
| Memory / tiering | `test/unit/memory/weighted-lru.test.ts`, `memory-store.test.ts`, `tiered-store.test.ts` |
| Cache-aside and telemetry | `test/unit/strategies/cache-aside.test.ts`, `cache-telemetry.test.ts` |
| Resilience | `test/unit/resilience/single-flight.test.ts`, `origin-bulkhead.test.ts` |
| Redis adapter and transport | `test/unit/redis/cache-adapter.test.ts`, `redis-config.test.ts`, `redis-connection.test.ts`, `redis-store.test.ts`, `command-admission.test.ts` |
| Public export boundaries | `test/unit/public/exports.test.ts` |

Seventeen TypeScript test files currently declare **106** scenarios. Dissolved miscellaneous suites: `bounded-cache.test.ts`, `cache-boundary-regressions.test.ts`, `cache-aside-public.test.ts` (cases redistributed above).

`pnpm --filter @offscreen/cache test` runs: production `tsc`, clears `build/cache-tests/`, compiles tests with `tsconfig.test.json`, then `node --test build/cache-tests/test/unit/**/*.test.js`. `typecheck` runs production and test TypeScript (`tsc --noEmit` and `tsc --noEmit -p tsconfig.test.json`).

## Semantics (no new guarantees)

- **Optional accelerator:** cache miss, bypass, or Redis unavailability must not change command authority or SQL truth. A missing/stopped Redis instance must not grant different command semantics.
- **Root adapter:** `createCacheAdapter` returns a typed `CacheStore` on the shared Redis connection plus startup `enabled` snapshot semantics. Prefer `CacheStore` + `bindCache` for new work.
- **Local single-flight:** coalescing is in-process only. This package does not implement distributed locks or cross-replica flight coordination.
- **Bounded command settlement:** Redis operations use admission caps, deadlines, and actual-settlement distinctions documented in the technical owner; package tests use injected clients/fakes and are not live Redis proof.

If a public snapshot looks stale, follow the **application read projection and invalidation identity** first, then this adapter. Never "repair" correctness by assuming a Redis value overrides PostgreSQL.

## Tests and verification status

The package exposes `build`, `typecheck` and `test`. Package tests use fakes and do not start Redis. `test/distributed/` contains the historical CACHE07 harness. **Do not run its legacy live CLI**: cleanup and verdict defects found in the 2026-11-25 source audit. VER06 migrates its scenarios to the shared verification runner; VER07 owns Redis/memory acceptance, VER08 SQL-origin and actual story snapshot acceptance. CACHE08 source Done for residual Redis lifecycle, single-flight retention, tier write verdict and envelope/decode bounds defects (package tests with fakes). CACHE09 is navigation and test naming only; public contracts and runtime guarantees are unchanged. CACHE10 source Done split memory/single-flight/tier owners (package tests with fakes; live NOT-RUN); public contracts unchanged. CACHE11 source Done colocates Redis modules under `src/redis/`, extracts envelope and shared command executor, and keeps adapter composition thin; package tests with fakes; live Redis/SQL acceptance remains NOT-RUN under VER07/VER08. Planned verification entry points (not claiming live PASS): `pnpm verify package cache --plan`, `pnpm verify package cache --profile recovery --live`. Consumer domain authority remains unchanged.