# HOR | Runtime Logging foundation renewal

**When:** 2026-12-02  
**Baseline:** `7d1033eb07e58cbf4083b0db2ab84e64618df054`  
**Authority:** owner HOR direct-main exception  
**Scope:** `packages/foundation/runtime-logging` — typed safe stderr logger, API producer migration, path reconciliation; no OTLP or collector changes.

## Integrated

- Relocated `packages/platform/runtime-logging/` → `packages/foundation/runtime-logging/`; `@offscreen/runtime-logging` identity preserved; removed unrestricted `writeRuntimeLog`.
- Implemented `createRuntimeLogger`, finite error vocabulary, defensive record construction, default stderr backpressure, and focused unit/typecheck tests.
- Migrated API executable producers to `apps/api/src/runtime-logging.ts` (`main.ts`, `app.ts`, `api-providers.ts`).
- Updated `packages/README.md`, [telemetry-and-diagnostics](../../../../docs/technical/observability/telemetry-and-diagnostics.md), and package README.

## Verification

See publication receipt (`pnpm --filter @offscreen/runtime-logging build && pnpm --filter @offscreen/runtime-logging test` when workspace dependencies permit).

## Remaining

- Worker and Agent Worker diagnostics renewal (legacy `writeRuntimeLog` callers not on the integrated tree).
- Governed application log lane with bounded transport and verified Loki admission.