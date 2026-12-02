# HOR | Cache — adopt mainstream LRU implementation

**When:** 2026-12-02  
**Baseline:** `593dc4f5be1e0b2b0e2516f846234cbe93b06c1b`  
**Authority:** owner HOR direct-main exception  
**Scope:** `packages/foundation/cache` — delegate weighted byte/count eviction to pinned `lru-cache@11.5.3`; preserve memory-store expiry and contracts.

## Integrated

- Runtime dependency `lru-cache@11.5.3` on `@offscreen/cache`; lockfile importer closure only.
- `weighted-lru.ts` stores `WeightedRecord` in `LRUCache` with `max`, `maxSize`, and `sizeCalculation`; custom Map/eviction loops removed.
- `memory-store.ts` unchanged (absolute expiry, purge-before-insert, clock injection).
- Deduplicated accidental twin import blocks in memory unit tests; fixed expired-entry purge scenario; four focused LRU regressions.
- README notes `lru-cache` as in-process eviction engine.

## Verification

Isolated temporary project (`/tmp/cache-lru-proof/cache`, pnpm `11.19.0`, lifecycle scripts disabled): `pnpm run build`, `pnpm run typecheck`, `pnpm test` — **108/110 pass** (two `public/exports` scenarios fail compiled `packageRoot` resolution to `src/core`, pre-existing path depth; all memory/LRU scenarios **23/23** pass).

## Remaining

- None for this HOR slice; Redis/tiered/resilience boundaries untouched.