# IF-E1-20 | Focused joint offline proof completion

**State:** Done (source scope). Owner-commissioned 2026-12-01 on `implementation/inference-foundation` at `26ad3007ed80784b057fd252db4734868a1f8fb2`. Test and fixture changes only; no production source, no live SQL/Temporal, funded inference, provider call, deployment or main integration. IF-E1-17..19 archives and their verdicts are preserved.

**Outcome:** Two proof gaps closed offline: (1) the actual `authorizeDispatch` global active-operation guard refuses a distinct foreign active operation with `conflict`, zero writes and no permit, while a closed foreign operation does not trigger it; (2) the history-projection SQL segment now stages a real protected-operator publication crossing with an unproved legacy verifier (`invalid-history`, unchanged pointer, revision, financial and legacy rows) before the positive revision 2/3 sequence.

**Write scope:** `packages/commerce/usage-custody/test/{dispatch.test.ts,fixture/settlement-harness.ts}`; `tools/verification/suites/packages/inference/{fixture-db,sql-cases,qualify.test}.mjs`. Not pursued by owner decision: duplicated lane-quiescence refactor and an extra tight-cap replay test (existing admission replay tests already distinguish fresh headroom evaluation).
