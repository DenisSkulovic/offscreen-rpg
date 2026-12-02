# D08-E1-R01 | source and ownership map

Verified source revision `1990a421c2070db107f3428483692e1a27386fed`. Scope: Restore mandatory owned lifecycle fences and real selected readiness. Actual remote target observed; local worktrees and installed/live behavior not inspected. No new schema or migration; no dependency addition. Source facts and exact corrections in [shared contract](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C1–C3.

| T-ID | Existing source and owner anchors | Assigned contract |
| --- | --- | --- |
| T01 | d08-zero-barrier.mjs::classifyD08Inventory, planDisable; d08-fixture-render.mjs::locate; d08-zero-barrier.test.mjs raw inventory fixtures | C1 |
| T02 | dev-lifecycle.mjs::runDevTiltLaunch, makeD08ParkBarrier, rollbackFailedOwnedStartup, d08OwnerObserver; dev-environment-session.mjs::parkSelectedEnvironment | C2 (lifecycle) |
| T03 | dev-tilt.mjs::runDevSelectedStatusCli; dev-agent-client.mjs::verifyIdentity, withOwnedAgentExec; dev-api-foundation-client.mjs::verifyApiIdentity, withOwnedApiExec | C2 (status/exec) |
| T04 | d08-ready.mjs::judge, observeD08PodReadiness, observeD08Ready; dev-status.mjs::collectWebDevServerReadiness, resolveDevImageConfigIds | C3 |

Actual negative source evidence: ordinary launch conditional at dev-lifecycle 2186; synthetic absence 1806; missing-session scaling 430–535; S4a default readiness probe at d08-ready 542–576; exact canonical renderer names in d08-fixture-render 57–83.

Pass-02 source mapping: `readEnvironmentSessionState` 1017–1045 reads original text; `writeEnvironmentSessionVerified` 1083–1125 has no complete prior equality. `parkSelectedEnvironment` 1641–1695 and 1986–2362 contain raw/failure/final writers; three v2 callers at dev-lifecycle 532, 1294, 3410. C2 owns exact-prior guard and all controlled writes.

Collision: R01 and R02 lasting writes disjoint. R03 waits on both. R01 shares DER/optional operator files with other Designs: coordinator must inspect active branches/worktrees and serialize actual affected writers. No shared generated outputs; all proof provider-free/offline.
