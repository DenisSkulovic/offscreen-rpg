# DE-E1-02R | Telemetry qualification integration and cleanup/custody verdict correction

**State: Done (offline corrective source; joint native qualification NOT RUN, remains DE-E1-03).** Source SHA `54e1c99ec57be9125cf5a1b1d3351bcb8e468b9f`. Gate: runtime build/typecheck/test-tsconfig PASS, runtime tests 45/45; Agent Core build/typecheck/test-tsconfig PASS, 33/33; runner and namespaces 47/47; `git diff --check` clean; Agent Core `src`, `mission.workflow.ts`, manifests and lockfile diff empty. Fake fetch and fake host only. Known fixture limit: a run passing all five cases then leaving an owned run unsettled is not drivable on the fake host (unsettled-after-cancel is covered on a failing scenario; close failure after five passes is covered).

**Prior state:** OWNER-COMMISSIONED corrective source pass (2026-11-28) on `implementation/durable-execution`, reviewed SHA `27766b0f6a210aa65b52f2cb5fc7ed8498f0d02b`. Records a correction to the archived [DE-E1-01](../2026-11-28--de-e1-01-temporal-runtime/CHANGE.md) and [DE-E1-02](../2026-11-28--de-e1-02-qualification-consumers/CHANGE.md) receipts, which are preserved unchanged. Existing accepted contracts only: [DE-E1-02 EXECUTION](../2026-11-28--de-e1-02-qualification-consumers/EXECUTION.md). DE-E1-03 remains uncommissioned.

**Boundaries:** no runtime architecture change, production Workflow change, fixture timing change, SDK upgrade, E2 source change, paid provider call, namespace creation, cluster operation or main merge. Offline source and fakes only. Affected offline suites and builds only.

## T01 | Complete telemetry qualification integration

Anchors: `packages/platform/temporal-runtime/test/traces.mjs` (createTraceSession, queryRequiredTraces, verifyBackendTrace); `packages/platform/temporal-runtime/test/qualification.mjs` and `packages/ai/agent-core/test/qualification.mjs` (finalized trace receipt, case binding); `infra/verification/smoke/temporal/qualify.mjs` (telemetryStatus, main). Narrow edits to Agent Core `qualification-scenarios.mjs` and `qualification-recovery.mjs` authorized for case binding only.

- Retain complete sanitized expected span records, physical observation keys and exact execution identity mapping from independently validated finalized cases.
- Runner connects `queryRequiredTraces` after positive exports with one shared 30 s retrieval deadline inside the overall process ceiling. Query exactly the five mandatory positive traces (28 spans). Never query the exporter-negative case.
- Require exact per-case cardinalities, distinct case/trace/run identities, nonempty expected mappings, exact backend multiplicity, resource, scope, attributes. Refuse duplicate attribute keys.
- Bind Agent Core researcher-tool and fresh-worker cases explicitly at their maintained scenario entrypoints, not by inferring from `startMission` arguments.
- Retain nonselected diagnostic observation/incomplete counts. Native execution status stays independent of telemetry status, but a requested joint qualification fails if required backend proof is missing or incorrect.
- Fake-fetch runner fixtures: actual GET dispatch, correct receipt consumption, missing/wrong/duplicate backend evidence refusal, no negative-trace query. No live backend.

## T02 | Enforce cleanup and custody verdict

Anchors: `packages/ai/agent-core/test/qualification.mjs` (close, residuals, runAgentQualification); `packages/platform/temporal-runtime/test/qualification.mjs` (owned-run cleanup); `infra/verification/smoke/temporal/qualify.mjs` (custodyVerdict, suite ceiling, finish).

- Require verified terminal settlement, including after cancellation, within existing bounded cleanup deadlines. An acknowledged cancel RPC is not settlement.
- Any unresolved acknowledged execution, failed cleanup, uncertain mutation outcome or failed journal operation prevents native PASS. Preserve exact owned identities and primary/cleanup errors.
- On suite ceiling: refuse further mutations, retain late acknowledgment evidence while the process lives, bounded cleanup of acknowledged owned resources only; never adopt an unknown execution or resend an ambiguous start.
- Offline fixtures: successful scenario followed by failed/uncertain cleanup cannot pass; a complete journal containing unresolved custody cannot certify success.

## Gate

Affected offline: `pnpm --filter @offscreen/temporal-runtime build|typecheck|exec tsc -p tsconfig.test.json|test`; `pnpm --filter @offscreen/agent-core build|typecheck|exec tsc -p tsconfig.test.json|test`; `node --test infra/verification/smoke/temporal/qualify.test.mjs infra/platform/temporal/tests/namespaces.test.mjs`; `git diff --check`; Agent Core `src` and `mission.workflow.ts` diff empty; no lockfile/manifest change. Native/live proof remains DE-E1-03.

## Reconciliation ledger

| Affected selected claim/heading | Authority | Target delta | Source delta & inspected SHA | Status/evidence tier | Negative proof | Map/link update |
| --- | --- | --- | --- | --- | --- | --- |
| Backend trace query in joint runner, exact cardinality/identity/duplicate-key refusal, explicit Agent case binding | DE-E1-02 archived EXECUTION (trace tooling, IR-H02) | unchanged contract; gaps corrected | `traces.mjs`, both consumers, `qualify.mjs`; SHA `54e1c99ec57be9125cf5a1b1d3351bcb8e468b9f` | source-tested with fake fetch, 5 GETs, negative never queried; backend NOT RUN | missing/wrong/duplicate span or attribute key, failed exports no GET, 404 shared deadline | runtime README |
| Cleanup settlement and custody verdict (IR-H01) | same (incremental custody receipt) | unchanged contract; gaps corrected | consumers' close/settle, `custodyVerdict`, ceiling handling; same SHA | source-tested with fakes; live NOT RUN | unsettled after cancel, ambiguous start, close failure after pass, complete journal with unresolved custody, ceiling late ack | runtime README |
| Joint native proof | work/designs/archive/durable-execution/README.md | still transferred to DE-E1-03, not marked passed | none | evidence-gated | live gates NOT RUN | Design README receipts table |
