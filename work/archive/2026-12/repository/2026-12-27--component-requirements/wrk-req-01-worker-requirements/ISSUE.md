# WRK-REQ-01 | The Worker app has a target requirement set

**Type:** Documentation
**State:** Done
**Standing:** Closed 2026-12-11. Merged to `main` on the owner's direction.
**Blocked:** no
**Parent:** [Component requirements](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11

## Outcome

[`apps/worker/REQUIREMENTS.md`](../../../../../../apps/worker/REQUIREMENTS.md) (ID prefix `WRK`) states what a generic background worker host must guarantee for every transport and every role. It then states how the Temporal source meets those guarantees, and what the Story Play role constrains. Every Worker test is a specification test titled with its IDs. Unbuilt statements have todo tests.

## Requirements

- **Kind of change:** requirements change (specification only). Production code does not change. Conformance is the next issue.
- **Sources:** the [`apps/worker` law](../../../../../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod), the system concerns linked from the set, and the owner decisions below.

## Owner decisions (2026-12-11)

The owner accepted every recommendation and asked that each follow industry convention for a generic worker.

| #   | Decision                                                                                                                                            | Where it is in the set                |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| D1  | One role per process; a role may consume several sources                                                                                            | WRK-1                                 |
| D2  | At-least-once delivery, acknowledged after the handler returns; handlers deduplicate on the unit's identity                                         | WRK-7, WRK-8                          |
| D3  | A poison unit is dead-lettered after a bounded number of attempts, and counted; it is never dropped and never looped                                | WRK-13                                |
| D4  | While a required dependency is down, readiness is false and units go back as retryable; intake pauses only where the transport supports it natively | WRK-14, WRK-15                        |
| D5  | A memory and event-loop objective, with numbers from a load test                                                                                    | Needs clarification note under Bounds |
| D6  | Per-source metrics and traces per unit                                                                                                              | WRK-39, WRK-40, WRK-42                |
| D7  | A fatal source failure ends the process; the orchestrator restarts it                                                                               | WRK-25, WRK-26                        |
| D8  | Payment webhooks arrive at the API and are recorded durably, then claimed by a Worker source; a lossy signal (LISTEN/NOTIFY) only wakes the Worker  | WRK-9, Not required                   |

## Handoff

- **Not built (todo tests):** WRK-13 (dead-letter count), WRK-14 (readiness ignores object storage), WRK-21 (no force time after the drain deadline), WRK-24 (a forced stop exits zero), WRK-26 (a run that ends without a signal exits zero), WRK-30 (readiness has no time bound), WRK-38 (unit records lack role, source, identity and attempt), WRK-39 and WRK-40 (no source or lifecycle metrics), WRK-42 (traces are off). WRK-58 (shutdown below the termination grace period) needs a deployment before analysis.
- **Needs clarification:** the memory and event-loop numbers (D5), from a load test of the Story Play role.
- **Demonstration owed:** WRK-5, WRK-7 and WRK-11 on a real Temporal server. The `TEMPORAL_CLI` tests (WRK-31, WRK-54, WRK-55) were NOT RUN here because no Temporal CLI is installed.
- **Tests:** `temporal-source.test.mjs` is new; it replaces the SDK with a fake and proves the host's startup, readiness, shutdown order, failure exits and source options offline. `start.test.mjs` gained refusal tests for an unknown role, caps out of range, a missing build identity and a missing bundle. Every existing test was retitled with its IDs.
- **Removed:** `story-play-dual-invokers.test.mjs`. It tested Story Play's own `createActivities` and two identity checks between objects the test itself created, so it proved no Worker statement. Story Play's own tests own that function.
- **Moved:** the README's Requirements section was replaced by the set; its "not done yet" paragraph moved to the README's Known gaps. `STATUS.md` now links the set.
- **Written into other owners' sets:** [OBG-32](../../../../../../infra/platform/observability/dev/REQUIREMENTS.md#required-behavior) (not built, todo test): the Overview dashboard shows each Worker source. New Worker log fields and metrics are admitted under OBG-4 by declaring them in `collector.yaml` during conformance. [API-69 to API-71](../../../../../../apps/api/REQUIREMENTS.md#required-behavior) (not built, todo tests): a request that starts a durable execution carries its trace context into it (WRK-42), and provider webhooks are checked by signature and then recorded durably and idempotently by event identity before success is answered (D8).
- **Owed to the application workloads set** (INFRA-REQ-01's `infra/kubernetes/charts/storyhand`, committed locally but not yet on `origin/main`): the Worker's termination grace period exceeds its drain deadline plus its cancellation and cleanup time (WRK-58), and its probes call `/startupz`, `/livez` and `/readyz`. They are drafted as WL-14 and WL-15 with tests, and land once that set is on `main`.
- Story Play already requires that duplicate deliveries and retried Activities converge to one outcome ([concurrency and durability](../../../../../../packages/domain/story-play/REQUIREMENTS.md#invariants)), which is what WRK-8 asks of a handler owner.

## Verification

- `node --test test/*.test.mjs` in `apps/worker`: 34 pass, 10 todo, 0 fail. The suite gated on `TEMPORAL_CLI` was skipped.
- `pnpm check:structure` and `pnpm docs:links`: see the commit.
