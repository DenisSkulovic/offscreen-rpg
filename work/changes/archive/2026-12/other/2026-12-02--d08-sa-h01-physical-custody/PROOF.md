# D08-SA-H01 | proof

Evidence tier: offline source, injected `d08Run` cluster only. No kubectl, cluster, browser, network, database or provider call. Native NOT RUN.

| Discriminator | Test (`tools/dev-environments/test/d08-custody-fence.test.mjs`) |
| --- | --- |
| Positive same-owner session park and no-session rollback still succeed through the fenced scale | `positive: same-owner session rollback…`, `positive: no-session startup rollback…` |
| Namespace replaced between preflight and scale refuses before any mutation | `session park: namespace replaced between preflight and scale…`, `no-session rollback: namespace replaced after preflight…` |
| Deployment replaced / resourceVersion changed after observation fails the atomic precondition | `session park: Deployment replaced…`, `no-session rollback: concurrent resourceVersion change…` |
| Registry namespace UID absent, positively captured physical UID stays bound | `registry namespace UID absent: first physical UID is bound…`, `registry UID conflicting with the physical namespace refuses` |
| Authority loss leaves session, registry and handoff bytes unchanged | namespace-replaced test (bytes), `authority loss mid-park (lock lost)…` |
| Missing, duplicate, foreign, deleting, unknown role refuse; already zero is a no-op | `plan: …`, `Deployment missing, duplicate or foreign…`, `observe: …` |

The replaced-namespace, bound-UID, positive and Deployment-replacement tests fail against the baseline `dev-lifecycle.mjs`.

Regression (same command set before and after, run in this worktree after `CI=true pnpm install --offline --frozen-lockfile`): `d08-lifecycle` 52/52, `d08-zero-barrier` 107/107, `d08-joint` 11/11, `d08-fixture` 25/25, `d08-render` 10/10, `dev-agent-worker` 69/69, `dev-agent-status-wiring` 18/18, `dev-api-foundation-joint` 22/22, `dev-api-foundation-lifecycle` 38/38, `dev-v2-cli-startup` 15/15, `dev-cutover-preflight` 4/4, `d08-custody-fence` 13/13.

Known baseline failures, identical names and counts at `4be63294d` and at this head (not changed): `dev-tilt` 5 (`collectSelectedSlotReadiness` ×2, `printDevStatus` ×3), `dev-environment-session` 1 (`verified session write refuses unowned pending…`), `dev-slot-startup` 1 (`reports omit credential material…`), `dev-toy-breaker-campaign` 1 (`live tenant trial proof scripts…`).
