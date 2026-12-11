# WORKER-02 | Activity-only Temporal host admission

**Objective:** Allow `Host.validateStart()` to admit activity-only native Workers without `workflowsPath` or `workflowBundle`.

**Source:** Baseline `0d5fa1ea7c8f9e32a92dfbb5e4c387007552d695`; integration target `main`.

**Proof:** `pnpm --filter @offscreen/temporal-runtime typecheck` and `pnpm --filter @offscreen/temporal-runtime test` PASS (injected unit tests only; no live Temporal qualification).

**Scope:** `packages/foundation/temporal-runtime` host admission, unit tests, package README; narrow contract note in `docs/technical/platform/execution-and-delivery.md`. No public API, connection acquisition, or lifecycle changes.
