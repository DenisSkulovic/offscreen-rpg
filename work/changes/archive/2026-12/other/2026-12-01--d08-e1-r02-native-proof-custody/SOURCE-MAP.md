# D08-E1-R02 | source and ownership map

Verified source revision `1990a421c2070db107f3428483692e1a27386fed`. Scope: Make native scope, wire and browser proof discriminating and fail closed. Actual remote target observed; local worktrees and installed/live behavior not inspected. No new schema or migration; no dependency addition. Source facts and exact corrections in [shared contract](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C4–C5.

| T-ID | Existing source and owner anchors | Assigned contract |
| --- | --- | --- |
| T01 | d08-native-owner.mjs::deriveRoleGraph, selectNativeApiTarget, observeNativeScope; d08-zero-barrier.mjs::classifyD08Inventory; d08-fixture-render.mjs::renderD08FixtureDocuments | C4 (serving selection) |
| T02 | d08-native-owner.mjs::readNativePlan, serializeReceipt, validateTransition, defaultReceiptFs, NATIVE_BOOTSTRAP | C4 (file and bootstrap) |
| T03 | d08-native-owner.mjs::readCapacity, defaultOpenExec, execNativeFixture; d08-native-fixture.ts::runFixtureCommand, runFault | C4 (wire and capacity) |
| T04 | d08-native-browser.mjs::observeResponse, classifyMe, retainedReplacement, proveHttpAndBrowser; apps/api/src/modules/auth/identity.ts::IdentityController.me; apps/api/src/application/http/response.ts::statusForRefusal | C5 |

Actual negative source evidence: zero-only classifier requires replicas=0, whereas deriveRoleGraph requires replicas=1; rendered launch annotation has no launch env; native-owner HTTP early return 1697–1710, fault finalKind 1788–1807; numeric me and C2 OR inference in browser 109–123 and 360–385.

Pass-02 source mapping: `execNativeFixture` 1568–1861 has independent callbacks and original lock; `readCapacity` 1185–1328 has multiple fixed-cap calls. `runFault` 864–970 swallows rollback failure and emits released before client/pool closure; `runFixtureCommand` 1016–1123 emits result before finally; `runHttp` 343–396 truncates. C4 owns deadline/wire/child tests and producer/validator; C7 defines replacement-lock witness.

Collision: R01 and R02 lasting writes disjoint. R03 waits on both. R01 shares DER/optional operator files with other Designs: coordinator must inspect active branches/worktrees and serialize actual affected writers. No shared generated outputs; all proof provider-free/offline.
