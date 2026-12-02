# D08-E1-R03 | source and ownership map

Verified source revision `1990a421c2070db107f3428483692e1a27386fed`. Scope: Ship the actual authorized native runner and retain honest proof/cleanup disposition. Actual remote target observed; local worktrees and installed/live behavior not inspected. No new schema or migration; no dependency addition. Source facts and exact corrections in [shared contract](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C6–C7.

| T-ID | Existing source and owner anchors | Assigned contract |
| --- | --- | --- |
| T01 | d08-native-owner.mjs::observeNativeScope, readCapacity, defaultOpenExec; dev-worktree-registry.mjs::liveDevRegistryRoot, acquireSlotOperationLock; dev-environment-session.mjs::readEnvironmentSessionState; dev-status.mjs::readinessFromRemoteObservation | C6 (mapping before CLI) |
| T02 | dev-tilt.mjs::direct invocation; dev-lifecycle.mjs::runDevTiltLaunch, runDevEnvironmentStop; d08-zero-barrier.mjs::inspectD08Layout, classifyD08Inventory; d08-native.mjs::withoutLock | C6 (CLI/partial) |
| T03 | d08-native-browser.mjs::WEB_ROUTES, classifyMe, proveHttpAndBrowser; d08-native-owner.mjs::execNativeFixture; d08-native.mjs::runNative fault callbacks; API-CONSTRUCTION.md A5 diagnostics | C7 (faults and ordinary checks) |
| T04 | d08-native.mjs::main, runNative, isDirectInvocation; d08-native-io.mjs::createNativeIo; d08-native-owner.mjs::writeRunReceipt; tools/api-integration/package.json::test:d08-native | C7 (composed closure) |

Actual negative source evidence: main direct invocation has no factory at d08-native 370–403; runner injected callbacks at 76–94; CLI is long-lived through port-forward (dev-lifecycle 3000–3170); actual lock/registry exports and native scope/transport mapping listed in C6.

Pass-02 source mapping: `runNative` 76–320 captures original lock, withoutLock releases/reacquires, persist closes over ctx.lock; `resolveDevImageConfigIds` 226–244 does not bound its own subprocesses; `readD08Inventory` and selected readiness nest runs. C4/C6 physical deadline binding and C7 staged ticket and explicit replacement-lock CAS are mandatory source postconditions.

Collision: R01 and R02 lasting writes disjoint. R03 waits on both. R01 shares DER/optional operator files with other Designs: coordinator must inspect active branches/worktrees and serialize actual affected writers. No shared generated outputs; all proof provider-free/offline.
