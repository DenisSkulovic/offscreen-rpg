# IF-E1-23 | Source map

Frozen base `47770eddcba737f6734f754f50bfbb9393f5c30d`. Source inspection confirms the independent Pass 02 findings. Local installed dependencies and worktree state unobserved. The previous joined IF21/IF22 receipts and all unaffected findings remain accepted.

| Owner | Actual interface and impact |
| --- | --- |
| `packages/commerce/usage-custody/src/runtime-factory.ts:43–50` | Frozen own-method runtime port, including synchronous consumePermit; unchanged. |
| `packages/commerce/usage-custody/src/operator.ts:338–end` | Frozen own-method operator port; unchanged. |
| `tools/verification/suites/packages/inference/fixture-db.mjs:997–1009,1035–1038` | Current Proxy substitutes immutable own function properties. Both factory wrappers pass through guardFixturePort. Replace only guard, preserve composition. |
| `native-cases.mjs:82–95,124,128–169` | Host/worker registered before verifyEndpointNamespace; direct catch bypasses registry; direct stopWorker bypasses phase admission; strict ok:true owned-Run disposer retained. |
| `native-cases.mjs:390–540` | Success, unbound, replacement/replay and cancel case worker stops. Cancellation finally must use fresh bounded cleanup and not silently advance after refusal. |
| `deadline-control.mjs:40–86` | Existing checkDeadline and deriveCleanupControl already express D/G and ownership. No changes. |
| `qualify.mjs:630–685,825–920` | Runner withholds close after unresolved case/fence; liveDeps catch owns composed acquisition teardown and uses fresh control. No changes. |
| `fixture-db.mjs:217–246` | Reverse order registry, checks deadline before each entry, sticky failure; no destructive SQL removal on failed native disposal. No changes. |
| `qualify.test.mjs:2550–end` | Mutable fake port test, nativeRig, composed fake runner, real native-case test with stub stopWorker; extend existing seams to reproduce both actual interfaces. |

No new schema/migration, role, package interface, provider or external-resource ownership. Current-control native custody limitation M01 accepted absent demonstrated successor overlap; leave untouched. L01 stale commission wording reconciled in group register; old immutable receipts remain historical.
