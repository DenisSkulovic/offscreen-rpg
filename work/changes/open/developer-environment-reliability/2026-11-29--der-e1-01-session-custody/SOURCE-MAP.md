# DER-E1-01 | inspected source

Baseline: `eb38918dbb42dca0033b8e2a09db34c83188fdcb`. Paths relative to repository root; `D/` = `tools/dev-environments/src/`, `DT/` = `tools/dev-environments/test/`, `AW/` = `apps/agent-worker/`, `IM/` = `infra/images/`.

| Source / anchor | Verified current behavior / affected contract |
| --- | --- |
| `D/domain/dev-worktree-registry.mjs` record definition; `readExistingRegistryV2`, `acquireSlotOperationLock` | Registry processIdentity `{pid,startTimeJiffies}` or null; v2 durable attachment/slot ownership separate from session. Explicit lock handle retained across async work. |
| `D/domain/dev-worktree-allocator.mjs` `attachDevWorktreeProcess`, v2 attach around 490, 603–605, 648–650 | Legacy writer sets processIdentity; v2 reservation/attachment starts with null lease and processIdentity. Preserve allocator/v1 behavior. |
| `D/domain/dev-process-identity.mjs` 25–59 | `/proc` ticks parser, bool `assessOwnedProcess` merges unreadable ticks and mismatch; callers cannot infer stopped from false. |
| `D/domain/dev-environment-session.mjs` 363, 424, 475, 712–718, 776–1214 | Atomic session write, optional binding match, lease optional in park; current already-parked branch checks only Tilt, `stoppedProcess` conflates unknown with reuse; final session retains historical PIDs. Existing six roles, optional UID, port fences and release behavior stay. |
| `D/application/dev-lifecycle.mjs` 356–457, 591–637, 965–1090, 1231–1395, 1515–1779, 1843–end | Bare rollback signals; ticks reread at cleanup; local snapshot precedence; lock released before supervisor writes; swallowed rejection; early exit race. Cancellation may start asynchronous cleanup while reconciliation still owns lock. Park must use current slot owner and latest exact same session. |
| `D/cli/dev-tilt.mjs` 219–254; `D/application/dev-agent-client.mjs` 100–188, 226–end | Selected status swallows session read; exec mandates lease and compares PID only. Existing cooperative exec lock and finalization remain. |
| `DT/dev-environment-session.test.mjs` 402–936; `DT/dev-tilt.test.mjs` 1022–1481; `DT/dev-v2-cli-startup.test.mjs` 82–184, 613; `DT/dev-agent-worker.test.mjs` 587–776, 881–1157 | Existing process, port, selected slot, signal ordering, optional custody, stop and T06 exec fixture owners; `DT/dev-web-readiness.test.mjs` 191–250, 268–287 owns supervisor fixtures; `DT/dev-fu03-startup.test.mjs` 79–208 owns multi-slot launch. |

Observed actual launch shape: `pid`, `processStartTicks`, nullable forward PID/ticks, `slotId`, `namespace`, `gamePort`, `tiltPort`, `startedAt`, `checkoutPath`, `parked:false`, `released:false`, optional `agentWorker`. No registry lease write. Public API remains same for v1 and existing CLI. Native adapter consumes the new shared observation in 03; do not modify it here.
