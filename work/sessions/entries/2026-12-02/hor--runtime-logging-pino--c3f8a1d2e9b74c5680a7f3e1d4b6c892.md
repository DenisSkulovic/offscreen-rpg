# HOR | Runtime Logging — adopt Pino

**When:** 2026-12-02  
**Baseline:** `6b762d366e1bb6d459366107e865063aefeb95a7`  
**Authority:** owner HOR direct-main exception  
**Scope:** `packages/foundation/runtime-logging` — delegate JSON serialization and severity emission to pinned Pino `10.4.0`; strengthen admission and delivery tests; reconcile pino lockfile closure only.

## Integrated

- Added runtime dependency `pino@10.4.0`; one private engine per `createRuntimeLogger` with synchronous bounded destination (4096-byte encoded line cap, newline-correct sinks, stderr backpressure and error disable).
- Replaced custom `JSON.stringify` path with validated record objects emitted through Pino; retained typed catalogs, error vocabulary, and four `src/` modules.
- Hardened catalog/payload admission (descriptor inspection, catalog bounds, field-name policy, null-prototype correlation, `errorKind` promotion vocabulary).
- Strengthened unit tests (20 pass) and added `test/typecheck/logger-vocabulary.typecheck.ts`; README distinguishes Offscreen policy from Pino engine.

## Verification

Isolated temporary project (`/tmp/runtime-logging-pino-proof/runtime-logging`, pnpm `11.19.0`, lifecycle scripts disabled): `pnpm run build`, `pnpm run typecheck`, `pnpm test` — **20/20 pass**.

## Remaining

- Worker and Agent Worker diagnostics renewal.
- Governed application log lane with bounded transport and verified Loki admission.