# W6-10b | Product Library first-story slice: reference catalogue, story archive and shared viewer

**State: COMMISSIONED — task releases and proof boundaries in the [group](../EPIC.md) and [TASKS](SUBTASKS.md).** Implementation branch `implementation/wave-vi-first-playable`; Change branch `change/w6-10b-library`. Dispatch only under the group commission; no deployment or integration into main is authorized.

- **Kind:** implementation.
- **Authority:** owner ratification of the Wave VI designs and shared contracts at `7aa286d42` (2026-12-06), scope: design, canon promotion and construction planning.
- **Owner direction:** spoiler deferral for the POC ([shared contracts §6](../../CONVERGENCE.md#6-developer-poc-scope-spoiler-deferral)).

**Outcome.** The creation form can list adoptable reference editions, and a current story member can browse the exact committed archive and its document history in the development POC ([PLIB §1–§5](../../product-library/E2-CANDIDATE.md#1-selected-for-the-first-story)). Both use one pure document viewer that the workbench also uses.

**Measurable postconditions:**

- `listCollections` returns only roots that `requireAdoptableEdition` would accept. A parity test asserts that every listed item adopts.
- Archive routes exist only when `OFFSCREEN_STORY_ARCHIVE=unfiltered-poc` is set together with `OFFSCREEN_DEPLOYMENT=development-poc`. Any other combination either refuses to boot or leaves the routes absent (404).
- An archive read never substitutes latest. An erased or corrupt body reads as a generic unavailable, never as a 500 or a substitute.
- The viewer renders untrusted Markdown with no raw HTML, no script and no automatic network request.

## Authority and baseline

- **Design:** [PLIB §2–§5, §9](../../product-library/E2-CANDIDATE.md#2-surfaces); [DWB §2](../../story-workbench/E2-CANDIDATE.md#2-experience) viewer paragraph.
- **Canon:** [security and trust boundaries](../../../../../../../docs/technical/platform/security-and-trust-boundaries.md) (named history, public head, frozen adoption).
- **Baseline:** latest main including WVW-08 T05a. T03 deployment schema is independently released; API and web portions consume exact source contracts below, not entire W6-08/W6-09 joins. Final API/route composition and native proof retain actual prerequisites. Source facts are in [SOURCE-MAP](SOURCE-MAP.md).

## Predecessors (exact postconditions consumed)

| Predecessor                 | Consumed                                                                                                                                                                                                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WVW-01 (on main via Wave V) | `requireAdoptableEdition`, `listDocuments`, `readDocument`, `listDocumentHistory`, `authorizeRead`                                                                                                                                                                     |
| WVW-08 T05a, T05            | Collections `listDocumentsAt` and `readDocumentAt`; Story Play `readArchive`, `readArchiveDocument`, `readDocumentHistory`, `readPublication`                                                                                                                          |
| W6-08                       | T03 controller source consumes `OwnerTagGuard` and actual archive/publication read contracts; shared registration and Problem Details/refusal-table wiring consume T02/T03 outputs. `offscreenDeploymentSchema` has no W6-08 dependency.                               |
| W6-09                       | T04 consumes T01 committed OwnerScope/layout contract, not all W6-09. `@offscreen/library-web` takes `ownerTag` as a page prop and sets the header in its own `queries.ts`, with no capability-package peer import. The picker UI is W6-09's and consumes T03's route. |

## Scope

- **Owned:**
  - `packages/platform/document-collections/src/collections/list-collections.ts` with its export and tests;
  - `packages/web/document-viewer/**` (`@offscreen/document-viewer`);
  - `packages/web/library/**` (`@offscreen/library-web`): the archive screens;
  - `apps/api/src/modules/{collections,story-archive}/**`;
  - `packages/domain/story-play/src/deployment.ts` (`offscreenDeploymentSchema`, the one closed `OFFSCREEN_DEPLOYMENT` enum, exported for W6-10 and the composition roots; distinct from the free-text telemetry label `DEPLOYMENT_ENVIRONMENT`);
  - `apps/web/app/(authenticated)/stories/[storyId]/archive/page.tsx`.
- **No migration.** No new table.
- **Excluded:**
  - public-scope discovery (held until public visibility activates);
  - spoiler classification and controls;
  - body search;
  - copy, retire and restore;
  - production archive access (needs the later classification evolution).

## Collisions

- `apps/api/src/{app.module.ts,config/env.schema.ts}`: W6-08 and W6-10.
- `apps/web/next.config.ts`: W6-09 and W6-10.
- `packages/platform/document-collections/src/index.ts`: WVW-08 T05a must be joined first.
- The lockfile: `react-markdown` (custodian).

## Route

- **Tasks:** [TASKS](SUBTASKS.md), T01–T05.
- **Proof:** [PROOF](VERIFICATION.md).
- **Split:** see the [W6-10 split note](../w6-10-workbench/ISSUE.md#route).
- **Dependents:** W6-10 consumes T02 (the viewer) and T03 (`offscreenDeploymentSchema`), and W6-09 T03 consumes T03's catalogue route, so T01–T03 can join early.

## Design-level acceptance left open

- P-06 (browser identity and scope switches) is W6-11.
- P-07 measures 1,000 editions with `EXPLAIN` before any new index, at joint qualification.
- Public-only staleness is confirmed with LIB when public visibility activates.

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Disposition                                                                                                                                                                                                                               | Evidence                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Product   | unchanged: implements the ratified PLIB first-story slice                                                                                                                                                                                 | owner ratification       |
| Technical | unchanged                                                                                                                                                                                                                                 | n/a                      |
| Code      | changed (files above). Negative: no managed root in the catalogue; no archive outside `development-poc`; no latest fallback; no working, scratch, draft, receipt or adopted-source read through the archive; no `dangerouslySetInnerHTML` | [PROOF](VERIFICATION.md) |
| Related   | group README register                                                                                                                                                                                                                     | link health              |

## Accepted maintenance correction (RH-MAINT-01)

`cacb7a4a0ada4b63c25c2f9ac6c562a333b9ac2a` on this branch makes `listCollections` accept well-formed Unicode name queries and refuse lone surrogates before SQL. Independent focused source review **ACCEPTED** it on 2026-12-07 (verdict relayed in chat); typecheck, unit 184/184, eslint and `git diff --check` PASS, integration NOT RUN. It stays here and joins with this Change. The acceptance covers that correction only, not the rest of W6-10b, and releases no task or gate.

## Reconciliation ledger (required before Done)

At closure:

- the group README register;
- the PLIB §8 counterpart rows (LIB `listCollections`, CAM/WVW-08 T05) marked consumed;
- PLIB-M1 closed;
- the CONVERGENCE §9 library row.
