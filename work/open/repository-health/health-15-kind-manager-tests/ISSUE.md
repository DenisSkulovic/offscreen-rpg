# HEALTH-15 | The Kind manager tests run in CI, and the stale foreign-context test is corrected

**Type:** Maintenance (test)
**State:** Done
**Blocked:** no.
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19 "ok sure, continue"

## Outcome

`infra/clusters/kind/manager/*.test.mjs` (config, host probe, lifecycle) run in `pnpm release:check`, which CI's infrastructure job already runs. The one failing test is corrected to the requirement.

## Requirements

- **Kind of change:** maintenance against the baseline.
- **Requirements built to:** [KND-8](../../../../infra/kind/REQUIREMENTS.md): deleting the cluster leaves other kubeconfig contexts unchanged; [KUB-18](../../../../infra/kubernetes/REQUIREMENTS.md): no release command reads or changes the current context. Neither requires a release create to refuse because a foreign context is current; the superseded manager restores the previous context, which `infra/kind` does not require (its Not required list). There is no development cluster any more; the allowance goes with the manager when INFRA-REQ-01 retires it. The [clusters README](../../../../infra/clusters/README.md) describes `up.sh` the same way. Refusing a foreign context applies once the owned cluster exists (commit 578855a3f, owner-reported, made absent-release creation beside a development context legitimate).
- **Verdict:** the test was stale; the code is right. No code changed.
- **Open questions:** none.

## Scope

- **In scope:** `lifecycle.test.mjs` (foreign-context case); the `release:check` script.
- **In scope, added 2026-12-19 ("ok so procceed"):** `infra/clusters/kind/release/up.test.mjs`, which ran nowhere, now runs in `release:check` too.
- **Out of scope:** `stack-preflight.mjs`, `cli.mjs`.

## Specification impact

| Specification | Disposition | Evidence or decision |
| ------------- | ----------- | -------------------- |
| Product       | unchanged   | no behavior change   |
| System        | unchanged   | no behavior change   |
| Component     | unchanged   | no behavior change   |
| Related pages | unchanged   |                      |

## Plan

1. Split the test: a foreign current context with the release absent creates and restores that context; with the release present it refuses `foreign-context`.
2. Add the manager tests and `up.test.mjs` to `release:check`.

## Verification plan

- **Acceptance criteria:** `node --test infra/clusters/kind/manager/*.test.mjs infra/clusters/kind/release/*.test.mjs` passes, 12 tests.
- **Not assigned here:** the full `release:check`.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 0              | 0                | 0            | 0              |
| Tests         | 20             | 3                | see commit   | see commit     |
| Documentation | 55             | 0                | see commit   | 0              |

## Progress

Done. The manager suite passed 11 of 11; `up.test.mjs` passes 1 of 1.
