# DE-E1-01 | Native Temporal host and strict namespace admission

**State: Done (offline source construction; joint native qualification NOT RUN, transferred to the Design).** Source SHA `fc73f0f11cb3b52d865c71bd114c1c6f7d0d1a39` on `change/de-e1-01-temporal-runtime`. Offline gate: `@offscreen/temporal-runtime` build/typecheck PASS, host tests 20/20; `node --test infra/platform/temporal/tests/namespaces.test.mjs` 15/15 (11 new, 4 existing unchanged); `pnpm install --frozen-lockfile` PASS; `git diff --check` clean. No native, live or provider call. Lockfile adds only the new importer.

**Prior state:**
**Kind:** implementation (source construction). **Standing:** READY (dependency-gated), [review 01](../../../../open/durable-execution/READINESS-REVIEW-01.md) at `22e788b30d271ce24b8adf83af12f6cbd4c0c478`; unchanged by [review 02](../../../../open/durable-execution/READINESS-REVIEW-02.md) at `94da6ab0e187d8a4decd6f03f659940dbfc1b8f5`; no commission. **Base:** `826adbc548b8acff9e49767389848c857432b497`; target `implementation/durable-execution` from verified current main after source reconciliation and owner commission; no E2 integration prerequisite. [Group](../../../../open/durable-execution/README.md) owns integration and reconciliation; [source map](../../../../open/durable-execution/SOURCE-MAP.md). [Selected Design](../../../../../designs/open/durable-execution/README.md).

**Outcome:** one Node-only reusable native Client/Worker host with tested lifecycle and additive strict qualification namespace owner route. No Workflow engine, public test export, production registration, SDK upgrade, live resource or provider operation.

**Owns:** new `packages/platform/temporal-runtime` (source, offline tests, README, manifest/tsconfig), `pnpm-lock.yaml`, additive `infra/platform/temporal/namespaces.mjs` and its namespace tests. Update package map and existing Temporal owner docs only to reflect actual construction; do not mark native proof passed. No Agent Core changes, app, E2 or legacy Workflow edits.

Read [tasks](TASKS.md) and exact linked [contracts](EXECUTION.md); [proof](PROOF.md) is the Change gate. T01 → T02 → T03; one bounded direct task/child at a time. T03 independent of host logic but same Change, serial to minimize coordination. Requires current-main affected source reconciliation and readiness/commission. E2 integration gates 03 only. Archive and join only after assigned offline checks. Transfer all joint proof to Design; no native qualification or main merge. Record actual commands/results and source SHA, preserve failures.

## Reconciliation ledger

| Affected selected claim/heading | Authority | Target delta | Source delta & inspected SHA | Status/evidence tier | Negative proof | Map/link update |
| --- | --- | --- | --- | --- | --- | --- |
| Native Temporal host custody | docs/technical/platform/execution-and-delivery.md#native-temporal-host-foundation-durable-execution-e1 | unchanged contract; realized offline | `packages/platform/temporal-runtime/{src,test}`; SHA `fc73f0f11cb3b52d865c71bd114c1c6f7d0d1a39` | source-tested offline with injected fakes 20/20; native NOT RUN | invalid options, partial acquisition, Worker.create failure, run/shutdown failure (no native close), overlap refusals, no unhandled rejection | packages/README.md, workspace README |
| Strict qualification namespace owner route | same, strict namespace owner | unchanged contract; realized offline | `infra/platform/temporal/namespaces.mjs` additive; same SHA | source-tested offline 15/15 (4 existing unchanged); native CLI absence spelling NOT RUN | forged/copied admission, target drift, existing, ambiguous absence, create-uncertain residual, wrong ID/retention | infra/platform/temporal/README.md |
| Joint native proof | work/designs/open/durable-execution/README.md | transferred, not marked passed | none | evidence-gated; owned by DE-E1-03 | live gates NOT RUN | Design README receipts table |
