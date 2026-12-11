# WORKER-03 | Independent Temporal worker connection ownership

**Objective:** Add `openTemporalWorkerHost` / `TemporalWorkerHost` so an execution host can run Workers with one `NativeConnection` and no bundled Client; keep combined `openTemporalHost` behavior for existing consumers.

**Source:** Baseline `ff7506784e073591948c71920cb885de0914c8e6`; integration target `main`.

**Proof:** `pnpm --filter @offscreen/temporal-runtime typecheck` and `pnpm --filter @offscreen/temporal-runtime test` PASS (injected unit tests only; no live Temporal qualification).

**Scope:** `packages/foundation/temporal-runtime` host types/factories, unit tests, package README; narrow note in `docs/technical/platform/execution-and-delivery.md`. No `client.ts`, qualification consumers, or `apps/worker` changes.
