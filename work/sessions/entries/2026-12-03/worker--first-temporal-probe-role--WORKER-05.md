# WORKER-05 | First executable worker role

**Objective:** Host one provider-free Temporal probe workflow/activity behind explicit `temporal-probe` configuration while keeping default `inactive` startup.

**Source:** Baseline `feaa1277164591043b20c61eca74feb073a82ac3`; integration target `main`.

**Proof:** `pnpm --filter @offscreen/temporal-runtime build`, `pnpm --filter @offscreen/worker typecheck`, and `pnpm --filter @offscreen/worker test` PASS (43 injected tests; native Temporal execution NOT RUN).

**Scope:** `apps/worker` configuration discriminant, `temporal-probe` role composition, bootstrap lifecycle integration, focused tests, README. No infrastructure activation or domain workloads.
