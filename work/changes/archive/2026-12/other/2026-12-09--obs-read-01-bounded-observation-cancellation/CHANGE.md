# Change: restore bounded release observation cancellation (OBS-READ-01)

**State:** Done (2026-12-09). Independent built-result review of `ad16130d5` (observed main `cb095cf35`): **REVISE**; runner replacements, existing SIGKILL witnesses, scope boundaries and retirement dispositions accepted for continuation; H01 (fractional timeout compatibility) corrected at `2bc7e6e81`. Independent focused confirmation **ACCEPTED** at `2bc7e6e81c5d4bb3b83ebfa8d057d1873e7230de` (observed main `1484e630a`): H01 closed, earlier accepted findings and proof boundaries intact, no Critical or High; the diagnostic-engine timing failure is nonblocking. Squash-joined to `main` at `d404b6d1d` ([archive ledger](../../README.md)). No live qualification is claimed.
**Kind:** `implementation` (defect correction).
**Approval and owner:** commissioned by the ChatGPT coordinator, 2026-12-09, after the targeted release retirement investigation; compact direct route.
**Planner admission:** compact direct work; this file alone carries impact and reconciliation.

> **Primary governing heading:** [whole observation deadline](../../../../../../docs/technical/platform/observability-native-infrastructure.md#whole-observation-deadline) ("use scoped synchronous SIGKILL timeout … no shell or detached reads").
> **Known trap / contrary case:** fixing the shared `common/commands.mjs::runPlatformCommand`, which other services use, or adding another runner; the existing `identity.mjs::runObservabilityReadCommand` already meets the contract.
> **Scope/permission:** the production runner defaults of `readiness.mjs` and `inventory.mjs`, one test file, the governing gap paragraph and the platform-estate backlog record. No deadline values, installer, receipt, artifact-history, common runner, dependency or infrastructure change; no live run.

## Outcome and motivation

Retained release observation stops a hung command with SIGKILL. Before this Change, `observeObservability`, `observeOperationalObservability` and `collectInventory` defaulted to `runPlatformCommand`. That runner uses `spawnSync`'s default SIGTERM, has no per-command ceiling and leaves stdin open. The defaults were handed down to artifact rendering, identity capture, inventory and the recheck, overriding the SIGKILL defaults those modules already had. `infra:status` (`infra-cli.mjs:567`), the live diagnostic (`diagnostic-live.mjs:118-130`) and installer plan/status (`install.mjs:290`) pass no runner, so all three ran under SIGTERM. A child that ignores SIGTERM could outlive its deadline. The ensure worker already used the SIGKILL runner and is unchanged.

## Authority and baseline

- **Technical:** the governing heading above.
- **Baseline:** planner-observed `69e2bc0e2`; built on `main` `efa7264d2` (no observability source or governing-doc change between them).
- **Integration:** `main`, after independent built-result review.

## Design (as built)

- `readiness.mjs` and `inventory.mjs` import `runObservabilityReadCommand` from `identity.mjs` and use it as the default `run`; the `runPlatformCommand` import and JSDoc references are gone from both. An injected `deps.run` still replaces the default, so test runners and the ensure worker's explicit runner behave as before.
- Compatibility of the read commands on these paths with the scoped runner, checked in source:
  - No call passes `input`, so ignoring stdin changes nothing.
  - Every timeout is an integer from 1 to 60,000 ms: Helm render `HELM_TIMEOUT_MS` 60,000 (`artifacts.mjs:646`); identity at most 15,000, floored by `createBoundedRunner`; inventory at most 10,000, floored by `remainingMs` (H01).
  - Clocks: the live diagnostic (`diagnostic-live.mjs::createObservabilityDiagnosticBudget`) and the ensure worker (`install.mjs:435`) default to `performance.now()`, which is fractional, and pass it down to `collectInventory`. The observers, `collectInventory` and identity capture otherwise default to `Date.now()`.
  - The result shape (`ok`, `status`, `stdout`, `stderr`, `timedOut`, `missing`) is identical, so `refuseRead`/`refuseCommand` mappings are unchanged.
- Command arguments, deadlines, identity checks, snapshot cleanup, pending handling and result mappings are untouched.

## Review 01 correction (H01)

**Finding:** `inventory.mjs::remainingMs` returned `deadline - now()` unrounded below 10 s. With the diagnostic's `performance.now()` clock that is fractional, and `runObservabilityReadCommand` rejects a non-integer timeout. The old form also ran a command with a 1 ms floor after the deadline had passed.

**Correction:** `remainingMs` floors the remaining time to whole milliseconds. It refuses with `unreadable: timeout` before starting a command when less than 1 ms remains; otherwise it returns `min(READ_TIMEOUT_MS, remaining)`. This follows `identity.mjs::createBoundedRunner`. The runner's validation and every budget are unchanged. The ensure worker uses the same `performance.now()` clock with an explicit SIGKILL runner, so it had the same latent exposure, and the same correction covers it.

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                                                                                                           | Related documents/maps to inspect                       | Evidence/decision |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------- |
| Product   | unchanged because release observability has no product page                                                                                                                                                                                                                         | none                                                    | n/a               |
| Technical | changed: `observability-native-infrastructure.md` whole-observation-deadline gap now covers only the numeric budgets and states that cancellation conforms. `platform-estate-simplification/README.md` records the investigation's facts and the coordinator's disposition          | `release-environment/README.md` (unchanged)             | review            |
| Code      | changed: `infra/platform/observability/readiness.mjs`, `inventory.mjs` (default runner, imports, JSDoc). Negative: no `identity.mjs`, `artifacts.mjs`, `install.mjs`, `receipt.mjs`, `artifact-history.mjs`, `common/commands.mjs`, `infra-cli.mjs` or `diagnostic-live.mjs` change | callers above, read                                     | `git diff --stat` |
| Tests     | changed: `tests/inventory.test.mjs` adds the default-runner witness                                                                                                                                                                                                                 | `identity.test.mjs` SIGKILL witness (reused, unchanged) | below             |

## Verification

- **Runner behaviour:** the existing `identity.test.mjs` witness "runObservabilityReadCommand SIGKILL on hang" (a child that ignores SIGTERM) is unchanged and passes.
- **Default selection:** two new tests put a fake `kubectl` first on `PATH`. It hangs and writes a marker if it receives SIGTERM. `collectInventory` and `observeOperationalObservability` are called with no runner and a 300 ms deadline. Both report `timeout`, and the marker is absent. **Negative control:** with the old `runPlatformCommand` default restored in a scratch copy, both tests fail with "kubectl received SIGTERM".
- **Fractional clock (H01):** two new `inventory.test.mjs` tests. With `now` 1000.25 and deadline 1500.9 the first command gets `timeoutMs` 500. With `now` 1000.5 and deadline 1001, `collectInventory` refuses with `unreadable: timeout` and the runner is never called. **Negative control:** with the old `remainingMs` restored, both fail (500.65 passed through; one command started past the deadline). The existing integer-clock inventory tests still pass.
- **Affected suites (after H01):** 192/193 in one serial run of `identity`, `inventory`, `readiness`, `artifact-history`, `e2-history`, `install`, `receipt`, `diagnostic-worker`, `verification/diagnostic-engine`, `verification/diagnostic`, `environments/infra-cli`. The one failure (nonblocking per focused confirmation) was `diagnostic-engine.test.mjs` "linux group kill reaches a non-detached grandchild". It is a 400 ms process-group timing test in a file this Change does not touch, and it imports no changed module. It passed 3/3 alone, and the whole file passed 7/7 on rerun, so it is recorded as a timing flake. `render.test.mjs` 29/29 PASS.
- `pnpm check:structure`: PASS against `origin/main` `efa7264d2`.
- **Inherited:** ESLint reports two unused functions in `readiness.mjs` (`inventoryRowKey`, `verifyHelmRevisions`), unchanged by this Change and recorded in the platform-estate backlog.
- **Not run:** no cluster, Helm, Kind or live diagnostic. No live qualification is claimed. `observeObservability`'s default has no separate witness: it is the same one-line default, and its only production caller passes the ensure worker's runner explicitly.

## Reconciliation

- **Retained:** deadline values, the ensure path, the receipt parser and the artifact-history variants, all under the INFRA B2 recovery hold; their simplification evidence is in the backlog.
- **Open:** the numeric budget discrepancy (gap paragraph), owner/planner ruling.
