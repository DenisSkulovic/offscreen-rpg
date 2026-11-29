# API-E1-03 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

apps/agent-worker/src/client/execution.ts::WORKFLOW_TYPE, WORKFLOW_EXECUTION_TIMEOUT, isRunId, sameMission, verifyExact, startRaw, submit/reconcile/get, Window; diagnostics.ts::Refusal; proof.ts imports startRaw/observeExact/isRunId and uses malformed proof raw arg, replay.ts imports WORKFLOW_TYPE. Tests import existing dist paths and Refusal instance. Source verifyExact reads description, full history first event, converter, profile and expected mission. CLI Window clamps at 1ms and has one-shot grace; do not make it HTTP machinery. Shared Node client exports must not leak into workflow/profile closure.

**Write collision:** 02 writes admission, 12 later writes proof child; no broad CLI refactor.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.
