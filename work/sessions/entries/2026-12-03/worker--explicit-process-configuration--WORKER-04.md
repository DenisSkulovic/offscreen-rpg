# WORKER-04 | Explicit worker process configuration

**Objective:** Make worker role and startup/shutdown lifecycle budgets configurable via environment variables while preserving inactive scaffold behavior.

**Source:** Baseline `737c7b6a33b0b7901e0763d739a20bef4cbd2bcf`; integration target `main`.

**Proof:** `pnpm --filter @offscreen/worker typecheck` and `pnpm --filter @offscreen/worker test` PASS (24 tests).

**Scope:** `apps/worker` env schema, bootstrap lifecycle timers, config/lifecycle tests, README. No transports, roles directory, or infrastructure changes.
