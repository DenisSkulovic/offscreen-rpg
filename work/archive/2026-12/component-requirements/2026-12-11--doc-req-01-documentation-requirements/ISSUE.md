# DOC-REQ-01 | The documentation tree has a target requirement set and specification tests

**Type:** Documentation
**State:** Done, 2026-12-11. The owner settled decisions D1 to D5, chose the operator service health page, and asked for the work to be committed and pushed to `main`. Decision records 0001 and 0002 stay `(not built)` under the [retrospective decision records proposal](../../other/2026-12-11--architecture-decisions/PROPOSAL.md).
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation)

## Outcome

`docs/` has one requirement set, [docs/REQUIREMENTS.md](../../../../../docs/REQUIREMENTS.md) (prefix `DOC`), in the [requirement-set shape](../../../../../.agents/rules/documentation.md#requirement-sets), and [specification tests](../../../../../docs/test/docs.test.mjs) for every statement a machine can check, run by `pnpm docs:check` in the documentation CI workflow. The six documentation rules keep the writing practice and cite the statements instead of restating them. Every page of one type has the same shape, and the pages conform, apart from the two old decision records.

## Requirements

- **Kind of change:** requirements change, then conformance of the pages to it.
- **Sources:** the owner-adopted documentation rules of 2026-12-10 ([product](../../../../../.agents/rules/product-documentation.md), [technical](../../../../../.agents/rules/technical-documentation.md), [architecture](../../../../../.agents/rules/architecture-documentation.md), [operations](../../../../../.agents/rules/operations-documentation.md), [decision records](../../../../../.agents/rules/decision-records.md), [documentation](../../../../../.agents/rules/documentation.md)), [WORKFLOW artifacts](../../../../../WORKFLOW.md#artifacts), [repository structure](../../../../../REPOSITORY-STRUCTURE.md), and the owner decisions below.
- **Industry basis:** ISO/IEC/IEEE 29148 (requirement characteristics, StRS and SyRS), 42010 with arc42 and C4 (architecture), Nygard and MADR (decision records), Diátaxis and SRE runbook practice (guides, runbooks), docs-as-code (documentation checked in CI beside the source).

### Owner decisions (2026-12-11, in conversation)

| #   | Decision                                                                                                                                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | The requirements live in `docs/REQUIREMENTS.md` and own what must hold; the six rules shrink to writing practice and cite the IDs; their audits check the IDs. |
| D2  | Specification tests are one `node:test` suite on the existing remark parser; it absorbs `orphan-docs.mjs`; no new dependencies.                                |
| D3  | The tests live in `docs/test/`.                                                                                                                                |
| D4  | Scope is `docs/` only. Root pages, `work/`, unit READMEs and component requirement sets keep their owners.                                                     |
| D5  | No exception without a serious reason. An irregularity found while writing the requirements is straightened out, in the requirements and then in the pages.    |

## Irregularities straightened out (D5)

| Found                                                                                                                                               | Now                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Six opening-line forms (`**Type:**`, bare `System requirements.`, `**View:**`, `**Guide.**`, `**Runbook.** Environment:`, scenarios' `**Checks:**`) | One form, `**Type:** <type>.` with bold labelled fields per kind (DOC-7). Kept differences have a reason: architecture views frame a concern (42010), runbooks an environment and trigger (SRE), guides a reader (Diátaxis), records the MADR metadata, routers none. |
| Scenarios opened with Checks instead of owns and does not own                                                                                       | Owns and Does not own, like every product page                                                                                                                                                                                                                        |
| `docs/product/admin/` organized by audience, while every other product folder is a type; two stakeholders pages with different shapes               | Operators are a user class of the one product: `experience/operator-accounts-and-spending.md`, `experience/operator-investigation.md`, `policies/operator-authority.md`; one stakeholders page (DOC-11, DOC-12)                                                       |
| About 120 page references written as code (`` `../policies/x.md` ``), invisible to the link check                                                   | Links (DOC-9)                                                                                                                                                                                                                                                         |
| `work/` and SHA links allowed in some areas only, by audit leads                                                                                    | One rule for every page, with the places a type requires one (DOC-10)                                                                                                                                                                                                 |
| `docs/README.md` exempt from "routers only route": a reset history section and `work/` links                                                        | Routes only (DOC-6); the reset record stays linked from STATUS                                                                                                                                                                                                        |
| Product headings allowed an `Example` exception no page used                                                                                        | Removed; examples are labelled in their text (DOC-19)                                                                                                                                                                                                                 |
| Concern coverage counted only concepts, flows, threat model and risks                                                                               | Any view (DOC-34). Engineering environment is linked from the deployment view; performance and capacity, which no view addresses, is a risk with an owner                                                                                                             |
| Deployment view linked a backlog proposal outside a _Target_ label                                                                                  | Links the risk instead                                                                                                                                                                                                                                                |

## Trace from the rules

| Former rule content                                                                 | Now                                      |
| ----------------------------------------------------------------------------------- | ---------------------------------------- |
| `docs:orphans` reachability; remark link check; router rules                        | DOC-1 to DOC-6                           |
| Opening lines of every type; product audit item 10                                  | DOC-7 to DOC-10                          |
| Product types table, singletons, shape, scenarios, audit items 3 to 9, illustration | DOC-11 to DOC-20, DOC-63                 |
| System concerns table; technical audit items 1 to 3, 5 to 7, 12 (system part)       | DOC-21 to DOC-24, DOC-63, DOC-66, DOC-67 |
| Architecture views, elements and diagrams, current and target, audit                | DOC-25 to DOC-35                         |
| Decision record format, statuses, significance, immutability, router, audit         | DOC-36 to DOC-46                         |
| Runbook and guide placement, sections, Exercised line, content standards, audit     | DOC-47 to DOC-62                         |
| Current state, standing, direction, generation rule                                 | DOC-63 to DOC-67                         |

Moved, not dropped: the rules keep the boundary tests, the "belongs elsewhere" tables, the decision record template, what each runbook section holds, the search leads and the reasons. The technical rule's audit now covers only documentation outside `docs/` (EPIC reference updated from item 8 to item 6). `scripts/repo-tools/orphan-docs.mjs` is removed; DOC-1 replaces it. The admin stakeholders page's content moved into the stakeholders page (jobs, personas, operator context of use) and the vision (the non-goal); its pointer to a backlog folder was dropped, since product pages link no work items.

## Specification impact

| Kind      | Disposition                                                                                                                                                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product   | Changed in form only: three operator pages moved into the type folders, the operator stakeholders merged into the one stakeholders page, opening lines and cross-references harmonized. No requirement's meaning changed.          |
| System    | Changed in form only: three pages gained the type marker.                                                                                                                                                                          |
| Component | Changed: new set `docs/REQUIREMENTS.md` (DOC-1 to DOC-67); link paths to the moved operator pages in the Entitlements, Admin and Stories sets.                                                                                     |
| Related   | Changed: the six documentation rules, `REPOSITORY-STRUCTURE.md`, `ENGINEERING.md`, `README.md`, `.agents/README.md`, `package.json` `docs:check`, `.github/workflows/docs.yml` paths, the architecture deployment and risks views. |

## Verification

- Requirements first: against the pages before conformance, the new suite had 12 failures (DOC-7 in four kinds, DOC-9, DOC-10, DOC-11, DOC-12, DOC-21, DOC-34, DOC-47, DOC-59).
- After conformance, `node --test docs/test/docs.test.mjs`: 34 PASS, 5 todo (decision records 0001 and 0002 under DOC-10, DOC-37, DOC-38, DOC-41, DOC-46), 0 FAIL.
- Link check on `docs/`, `.agents/` and every other touched file: PASS. `pnpm check:structure`: PASS. ESLint on `docs/test`: PASS.
- `pnpm docs:check` as a whole: FAIL before and after, from broken links outside `docs/` (`packages/ai/models/CONTRACT.md`, `packages/web/design-system/README.md`, `work/backlog/usage/GUIDANCE.md`, `work/open/architecture-decisions/drafts/*`). Not in this scope; the documentation CI workflow is red on `main` until they are fixed.

## Handoff

- **Not built:** decision records 0001 and 0002 (DOC-10, DOC-37, DOC-38, DOC-41, DOC-46). The [retrospective decision records proposal](../../other/2026-12-11--architecture-decisions/PROPOSAL.md) supersedes them with 0004 and 0005 once the owner accepts its batch.
- **Resolved after the merge:** the operator Jobs table states goals, not requirements; the vision's "shows their failed or stale states" clause moved to a new [operator service health](../../../../../docs/product/experience/operator-service-health.md) page as a not-built statement (owner decision, 2026-12-11).
- **Outside D4 scope:** eight component requirement sets (`domain/admin`, `domain/stories`, `domain/story-play`, `foundation/config`, `tools/api-integration`, `tools/storyteller-publish`, `infra/host`, `infra/monitoring`) still use an older opening and no statement IDs. They are open rows of the [component requirements epic](../../../../open/component-requirements/EPIC.md); each gets the template opening when its unit issue rewrites the set.
- **Inspection-only statements:** 37 of 67; 30 are tested. Each rule's audit checks the inspection statements by ID.
