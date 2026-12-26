# GEN-01 | A generic package can be lifted out with nothing of the product in it

**Type:** Improvement
**State:** Proposed
**Blocked:** the owner decides rows 9 to 11 of the plan; row 12 was approved on 2026-12-26 and is being designed
**Parent:** none
**Target branch:** `main`
**Branch:** none yet
**Selected by:** not selected

## Outcome

No name, column, route, default, sample or file of a generic unit carries the product's words, except the few that stay for a stated reason. The generic units are those of [law 4](../../../.agents/rules/architecture-boundaries.md#engineering-laws). Their requirement sets, README files and comments are already rewritten; this record holds what is bound in code, configuration and stored data.

## Requirements

- **Kind of change:** maintenance (perfective), except rows 3, 7 and 9 to 12, which change a route, what a Collector admits or stored data and so change their statements first.
- **Requirements built to:** [law 4](../../../.agents/rules/architecture-boundaries.md#engineering-laws), and the requirement set of each unit named in the plan.
- **Open questions:** rows 9 to 11 change stored names. The owner decides each. The owner approved on 2026-12-26 that the application's migrations leave the db package (row 12).

## Scope

- **In scope:** the rows of the plan, each a pull request of its own.
- **Out of scope:** new options or layers for consumers that do not exist (law 2), and publishing a package.
- **Removed or replaced:** each old name; none stays beside the new one.

**What stays, and why:**

| Name                                                                                     | Reason                                                                                                  |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| The package scope `@offscreen/`                                                          | It names the repository, not the product's content; every import carries it                             |
| Telemetry names `offscreen.*`                                                            | Dashboards, alerts and the Collector's list read them; a new name cuts every series in two              |
| The service names `game-api`, `game-web` and `game-worker`                               | Each application gives its own; no generic package holds one                                            |
| The headers `X-Offscreen-Owner`, `X-Offscreen-Quote` and `x-offscreen-client-ip`         | Browser, API and proxy have to agree on them, and they say nothing of stories                           |
| The encoding mark `offscreen/claim-v1` of Temporal Payloads                              | It stands in stored payloads                                                                            |
| `storyhand_user_id`, `storyhand-billing-…` and the name of the command                   | They stand at Stripe, on customers and in idempotency keys, where a new name would lose the old records |
| The entries `./composition` and `./administration` of Usage, open to named packages only | The limit is a rule of this repository in `.dependency-cruiser.cjs`, not of the package                 |

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                                                                    |
| ------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product       | unchanged   | No person sees a difference                                                                                                                                             |
| System        | unchanged   | No guarantee changes                                                                                                                                                    |
| Component     | changed     | Row 3: the API and Document Collections. Row 7: the development Grafana group. Row 9: Usage (USG-114, USG-46). Row 10: Entitlements (ENT-1, ENT-34). Rows 11 and 12: db |
| Related pages | changed     | [Information view](../../../docs/architecture/information.md) and [database guide](../../../docs/guides/database.md), with rows 9, 11 and 12                            |

## Plan

Smallest first. Rows 1 to 8 need no decision of the owner.

| #   | Where                                                                                       | What binds it to the product                                                                                                                                | Change                                                                                    | Size                                                            |
| --- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 1   | `infra/platform/observability/dashboards/shared/overview.json`                              | A row titled "Gameplay" and two Storyteller panels in a shared dashboard                                                                                    | Name the row after what it shows; move the two panels to a dashboard of the application   | small                                                           |
| 2   | `packages/ai/model-execution/src/images/image-job-policy.rules.ts`                          | `IMAGE_JOB_SIZE`, 1,024 by 768, suits today's one consumer                                                                                                  | The consumer passes the size                                                              | small                                                           |
| 3   | `packages/platform/document-collections/src/schemas/collection-routes.schema.ts`            | `usableAsStoryReference`, always `true` and discarded by the API                                                                                            | Drop it from the route, the API and Stories Web                                           | small, 8 files                                                  |
| 4   | Test samples of Usage, Text Versioning, Model Execution, Agents, db, config and Billing Web | Story words in sample texts and ids                                                                                                                         | Neutral samples                                                                           | small                                                           |
| 5   | Test samples of `web/http` and `web/authn`                                                  | Paths and texts of stories                                                                                                                                  | Neutral samples                                                                           | small                                                           |
| 6   | Test samples of Document Collections, about 124 lines                                       | Texts and scope ids of stories                                                                                                                              | Neutral samples                                                                           | medium                                                          |
| 7   | `infra/platform/observability/dev/collector.yaml`                                           | The list admits only the Storyteller's log line `story attempt ended`, the span source `offscreen.story-play` and its keys (`storyId`, `offscreen.story.*`) | The application hands the Collector its part of the list; the group keeps the generic one | medium                                                          |
| 8   | Examples in `packages/web/design-system/stories/`                                           | Sample texts from stories. Storybook's own word "story" stays                                                                                               | Neutral samples                                                                           | medium, screenshots change                                      |
| 9   | `packages/commerce/usage`                                                                   | `storyId`, the column `story_id` and the check `usage_operation_story_check`                                                                                | `subjectId`, `subject_id`                                                                 | medium, migration                                               |
| 10  | `packages/commerce/entitlements`                                                            | `live_writing` in the catalog and in a check of the database                                                                                                | The application passes its catalog, and the check no longer names a feature               | medium, migration                                               |
| 11  | `packages/foundation/db`, `infra/`, the grants in the migrations                            | The roles `game_migrate` and `game_runtime`                                                                                                                 | Neutral roles, given by the environment                                                   | large, every environment                                        |
| 12  | `packages/foundation/db/migrations`                                                         | All 48 migrations of the application lie in the generic package, and `./test-database` applies them                                                         | They move to a unit of the product layer, and db receives the folder                      | large; the one thing that really stops db from being lifted out |

## Verification plan

- **Acceptance criteria:** for each row, a search of the unit for the product's words finds only what stays; the unit's own tests pass unchanged except for names; for rows 9 to 12, a database with today's data upgrades and reads the same.
- **Checks and verification points:** the unit and integration tests of the units of the row, `pnpm check:trace`, and for row 7 the integration tests of the Grafana group.

## Progress

Recorded; nothing is built. Next: the design of row 12, which the owner approved on 2026-12-26; the owner decides rows 9 to 11.
