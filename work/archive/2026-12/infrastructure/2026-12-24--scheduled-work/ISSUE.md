# SCHED-01 | Billing's repair runs by itself, and background work gets the mechanism of its kind

**Type:** Feature
**State:** Done
**Blocked:** no
**Parent:** none
**Target branch:** `main`
**Branch:** `feature/scheduled-work`
**Selected by:** owner, 2026-12-24

## Outcome

In the release environment a lost Stripe event is made good without anyone starting a command, within minutes for the first few hundred members, and the next piece of background work does not default to Temporal.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** WL-21 to WL-23, PG-7 and IMG-5; BIL-24 and BIL-25 stay as they are.

## Owner decisions

- 2026-12-24: CronJobs for simple periodic work, RabbitMQ for many small jobs or several consumers, Temporal for heavy, complex workflows that need persistence ([0015](../../../../../docs/decisions/0015-background-work-mechanisms.md)).
- 2026-12-24: the CronJob is added to the Kubernetes definition; nothing is deployed.

## Allocation

| Responsibility                                                             | Owner                                | Covered by                                              | Rejected placements                                                                                                                |
| -------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| What one repair does, its bound and its exit status                        | `@offscreen/billing`                 | BIL-24, BIL-25                                          | none: it does not move                                                                                                             |
| When the repair runs, that runs do not overlap, and how long one may take  | `infra/kubernetes/charts/storyhand`  | Owns "how … run on Kubernetes"; WL-22, WL-23            | Billing: it would hold a clock, and one for each process. The Worker: it hosts sources of work and refuses a scheduler of its own. |
| That billing is on in an environment, and who receives the Stripe settings | `infra/kubernetes/charts/storyhand`  | WL-21                                                   | The Worker's Secret: it needs none of them (least secret per process)                                                              |
| That the database admits the repair                                        | `infra/kubernetes/platform/postgres` | KUB-25: the service that receives a flow names it; PG-7 | The application chart: it does not own the database's policy                                                                       |
| The command in an image                                                    | `infra/images`                       | IMG-5                                                   | A new image: the API image already carries the package and the migration command                                                   |
| Which mechanism a kind of background work gets                             | Architecture description             | P9 of the solution strategy                             | The Worker's requirements: they bind one application                                                                               |

## Scope

- **In scope:** the decision record, P9, the CronJob, and the API's Stripe settings, without which the repair has nothing to repair.
- **Out of scope:** a deployment; RabbitMQ and its first consumer; alerts on a failed run; moving Story Play's image disposal and cost correction.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                         |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------------------ |
| Product       | Unchanged   | The membership page already promises the state Stripe holds                                                  |
| System        | Unchanged   | Its guarantees name no mechanism                                                                             |
| Component     | Changed     | WL-21 to WL-23, PG-7, IMG-5; the Worker's and Billing's "Not required"                                       |
| Related pages | Changed     | 0015, solution strategy, deployment, durable execution, the READMEs of Billing and of the release definition |

## Verification plan

- The rendered chart shows WL-21 to WL-23, offline, on every environment.
- The command runs from a built API image against a disposable database without Stripe settings and refuses with status 1, which shows that the image carries it.
- Running on a cluster: NOT RUN, no deployment is authorized.

## Plan

1. The decision, P9 and the requirements, with the allocation reviewed by someone else.
2. The chart's and the image's specification tests, seen failing.
3. The CronJob, the value `billing.enabled` and the API's Stripe settings.
4. One review of the result, then `main`.

## Footprint

One new template in the chart, one value, three settings of the API; no application code.

## Progress

- 2026-12-24: step 1 written and reviewed: revise. The database would have refused the repair (PG-7 added), WL-23 promised more than a CronJob gives, and P9 now names the work that does not follow it yet.
- 2026-12-24: steps 2 and 3 built; the API image was built and carries the command. The result's review found that no API Pod of the chart could start, because WL-20 gave it one story setting without the others; corrected here, because the repair is worth nothing without the API.
- 2026-12-24: the result and its corrections were reviewed and accepted. What is left lives in the known gaps of [Billing](../../../../../packages/commerce/billing/README.md) and of the [application chart](../../../../../infra/kubernetes/charts/storyhand/README.md); a run on a cluster is NOT RUN.
