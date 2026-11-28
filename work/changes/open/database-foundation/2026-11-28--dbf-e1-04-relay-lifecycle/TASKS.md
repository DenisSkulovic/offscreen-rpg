# DBF-E1-04 | tasks

Serial T01 → T02 → T03; no native Temporal or SQL. Parent verifies source gate.

## T01 | Preserve relay/Worker/connection cleanup order
DEPTH=PATCH. May write `apps/worker/src/runtime/index.ts`, new `apps/worker/src/runtime/relay-lifecycle.ts`, new `apps/worker/test/relay-lifecycle.test.ts`. Read startRuntime, closeWorkerConnections, runRelay, [Runtime stop owner](EXECUTION.md#runtime-stop-owner). Implement exact done/stop/primary behavior and deterministic fake tests in PROOF. No other runtime files. T03 executable gate; stop if actual Worker state/closure conflicts with selected contract. Receipt ordering and failure tests.

## T02 | Preserve bootstrap failure through cleanup
DEPTH=PATCH. Requires T01. May write `apps/worker/src/bootstrap/main.ts`, new `apps/worker/src/bootstrap/relay-custody.ts`, `apps/worker/test/relay-lifecycle.test.ts`. Read main, helper contract [Bootstrap owner](EXECUTION.md#bootstrap-owner). Implement exact structural helper and wiring, safe report, memoized stop and signal unregister order. Add fake tests per PROOF. T03 owns executable gate. Stop on lifecycle/ownership contradiction; no changes to control/executor. Receipt exact tests.

## T03 | Verify focused worker behavior
DEPTH=VERIFY. Requires T01/T02. Run PROOF commands, local bounded corrections in owned paths only. Stop on unrelated or material defect. Parent reviews source and proof, archives and joins.
