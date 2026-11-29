# DER-E1-01 | dispatch

Read only the selected card and linked contract sections. All T-IDs sequential; each uses injected tests. `D/` and `DT/` as in SOURCE-MAP.

## T01 | Shared process/session authority
Prerequisite: verified branch and baseline. Write `D/domain/dev-process-identity.mjs`, `D/domain/dev-environment-session.mjs`, `DT/dev-environment-session.test.mjs`. Initial anchors: process `assessOwnedProcess`; session `readEnvironmentSession`, `reservationMatchesSession`, `parkSelectedEnvironment` (776–1214). Implement EXECUTION §§1–2, including the park target check, before/after signals and already-parked branch. Keep legacy `assessOwnedProcess` ABI, no v1 migration. Check new domain table and existing park tests with `node --test DT/dev-environment-session.test.mjs` (expand abbreviation). Receipt: new export signatures, fixture results and zero foreign signal/scale assertions. Stop on registry shape disagreement.

## T02 | Launch/rollback transaction
After T01. Write `D/application/dev-lifecycle.mjs`, `DT/dev-tilt.test.mjs`, `DT/dev-web-readiness.test.mjs`, `DT/dev-fu03-startup.test.mjs`. Anchors: `rollbackFailedOwnedStartup` 356–457; `runOwnedEnvironmentParkOperation` 965–1060 and `settleOwnedEnvironmentPark` 1067–1090; launch 1231–1395 and 1515–1779; `superviseOwnedWebPortForward` 591–637. Implement EXECUTION §§3–4. Replace the old missing-ticks fixture expectation with refusal/retained uncertainty, not a PID-only signal. Use fake child/lock/clock. Run dev-tilt test. Receipt includes event ordering and all early-exit/lock paths.

## T03 | Selected status/stop and live exec
After T02. Write `D/cli/dev-tilt.mjs`, `D/application/dev-lifecycle.mjs` selected stop only, `D/application/dev-agent-client.mjs`, `DT/dev-v2-cli-startup.test.mjs`, `DT/dev-agent-worker.test.mjs`. Anchors: `runDevSelectedStatusCli`; `runDevEnvironmentStop` 1843–end; `verifyIdentity`/`sameIdentity`/`withOwnedAgentExec`; existing T06 fixtures. Implement EXECUTION §5. Existing exec lock/stdio/journal protocol and return classifications preserved. Run two named test files and affected lifecycle tests. Receipt: no spawn on mismatch, genuine null-lease fixture admits one, legacy lease conflicts refuse. Stop if existing consumer requires a changed public contract.

## T04 | Joined source and regression proof
After T01–03. No additional implementation scope. Coordinator runs PROOF exact suites once, checks diff/exports and targeted source call sites, records results. Fix only localized failures caused by this Change; baseline failures adjudicated as specified. Do not perform native operations or archive a claimed native PASS.
