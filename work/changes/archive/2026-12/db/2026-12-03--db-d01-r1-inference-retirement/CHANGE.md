# DB-D01-R1 | Retire inference qualification suite and Temporal qualify runner (CONSUMERS §3a R1)

**Status:** Done on `implementation/database-runtime` (commissioned 2026-12-03).

Deleted atomically: `tools/verification/suites/packages/inference/**`, `packages/ai/models/test/native/typed-inference.workflow.ts`, `infra/verification/smoke/temporal/{qualify,qualify.test}.mjs`, the `qualify` scripts of `temporal-runtime` and `agents`; removed `agents`, `models`, `usage`, `temporal-runtime`, `@temporalio/client`, `@temporalio/worker` from `tools/verification/package.json` (no retained import; verified by grep); lockfile regenerated in the same commit; READMEs/runbook references reworded. No durable record, table or paid path touched.

Proof: frozen-equivalent install; `module-graph` and `infra-layout` tests and `tools/verification/runner` tests show the same pass/fail counts as main (44/2 and 15/16, pre-existing); no remaining importer of removed paths (`git grep`). Native Temporal/SQL NOT RUN. Next: R2 (AGT harness), R3 (WRK probe), then R4.
