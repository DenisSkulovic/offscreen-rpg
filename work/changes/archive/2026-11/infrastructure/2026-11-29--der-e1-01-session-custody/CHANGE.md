# DER-E1-01 | V2 process authority and lifecycle transaction

**Status:** Done at source scope 2026-11-29; native NOT RUN (not authorized). Source commits `6f151e768` (T01), `0dd533281` (T02), `d6b6b4621` (T03), `1f435eefd` (T04 fixture repair) on `change/der-e1-01-session-custody`, base `6bb714ebc`. Original packet baseline `eb38918dbb42dca0033b8e2a09db34c83188fdcb`. Target: `implementation/developer-environment-reliability`.

**Outcome:** a genuine v2 launch with null registry lease/processIdentity can be observed, used and parked; competing/stale launchers cannot resurrect or overwrite a session or signal a foreign process. Correct A1/A2 and ephemeral rollback finding. Reuse accepted developer environment ownership/tenant contract, not a registry redesign. No new persistent lease, process schema or optional record format; legacy v1 route remains compatible. Source gate only; downstream native process observation in 03. The four tasks are sequential because the authority and its writers form an atomic correctness boundary; splitting into independently exposed Changes would leave incompatible callers.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md) · [EXECUTION](EXECUTION.md).

Coordinator owns bounded task receipts, exact scoped diff, assigned checks, serialized join and normal retirement. No live Docker/Kind/SQL/Temporal/provider operation, registry migration, tenant deletion, release edits, or changes outside write ownership. Injected fixtures only. Canonical documentation and evidence reconciliation belong to acceptance lead at joined tip; do not race the concurrent technical-knowledge renewal. Report any material source drift, unsafe intermediate state or failed required check to planner. No new queue selection.

## Closure receipt (2026-11-29)

**Proof (fakes only, no live operation):** nine PROOF suites 221/221 PASS; `dev-agent-generation` 14/14 and `dev-agent-proof-session` 23/23 after adding `startedAt` to their session fixtures; `dev-agent-status-wiring` 15/15 after fixture update; `infra/verification/dev-environments` suites 0 fail. Full `tools/dev-environments/test` directory: only `dev-docker-context` (1), `dev-slot-startup` (3) and `dev-toy-breaker-campaign` (1) fail, identically at main baseline `6bb714ebc`; outside 01 write scope, DER-E1-04 adjudicates the shell fixtures. No native qualification credit.

**Open items transferred (none Critical/High):**
- Medium: selected status with an **absent** session now exits 2 without agent-worker diagnostic lines (previously printed e.g. parked-violation); `dev-agent-status-wiring` updated accordingly. Acceptance lead decides whether diagnostics should still print on non-ready.
- Medium: `runOwnedEnvironmentParkOperation` falls back to the injected owner only when the registry file is missing (fixture compatibility).
- Low: no dedicated test for the supervisor-outcome handler branches in `dev-lifecycle.mjs`; no dedicated test that selected stop with a scope-mismatched owner makes no signal/scale (returns before park).
- Low: `observeV2SessionOwnership` has an undocumented `requireIncarnation:false` option used only by `ownedEnvironmentSessionPid`; undocumented state/reason choices (mixed park flags -> conflict `park-flags-inconsistent`; nonparked without Tilt identity -> `tilt-missing`).
- Acceptance lead: reconcile M01 cooperative-PID limitation into `docs/technical/platform/developer-environments.md`; `apps/agent-worker/test/qualification-native.mjs` and `infra/verification/dev-environments/dev-environment-live-dispatch.mjs` import changed exports (`readEnvironmentSession` now throws on unreadable/corrupt) and were not live-run; 02 consumes this source after join.
