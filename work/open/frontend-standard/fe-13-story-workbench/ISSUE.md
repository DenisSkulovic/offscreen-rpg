# FE-13 | Story Workbench follows the web rules, in the shape of billing and authn

**Type:** Improvement
**State:** In verification
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-13-story-workbench`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

A reader who knows `packages/web/billing` finds everything in `packages/web/story-workbench` where they expect it. The panels show loading, failure and controls with the design system's parts, and what the workbench reads, hides and keeps is unchanged.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [SWB-10, SWB-14, SWB-16 and SWB-20](../../../../packages/web/story-workbench/REQUIREMENTS.md#required-behavior) and the file list. SWB-21 no longer names a tab: the Story Play renewal removed the tabs. Unchanged, and proven again: the other statements on access, currency and evidence.
- **Open questions:** none.

## Scope

- **In scope:** the package.
- **Out of scope:** other packages, `apps/web`, the live preview that never arrives (below).
- **Investigated source:** the package with its tests, its two mounts in `apps/web`, the design system, `keepStreamOpen`, and the development stream of the API.
- **Removed or replaced:** `dev-stream.ts`, `read-state.tsx`, `side-panel.tsx`, `panel-toggles.tsx`, the listeners for named events, which the API never sends, and the exported props types, which nothing imported.

### Where the package departed

| Rule                                                     | Departure                                                                           | Now                                                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| A topic file holds no network, clock or React            | `dev-stream.ts` held a connection and its timer, and a hook wrapped it              | One hook, `use-dev-events.ts`                                             |
| A look and a control exist once                          | Own read failure, loading text, page frame and title; two raw buttons               | `ReadFailure`, `Loading`, `Page`, `PageHeader`, `TextLink`, `Button`      |
| One union, never several booleans                        | `loading`, `failed` and absent rows handed to both panels; three facts of a preview | The session shows the states of the read once; `LivePreview` is one value |
| A file exports one component; one used once stays inside | Two screens in one file; toggles and side panel in files of their own               | `embedded-workbench.tsx`; the parts stand in `workbench-layout.tsx`       |
| An effect lives in a hook; a component reads no route    | An effect in the session                                                            | In `use-inspection-evidence.ts`                                           |
| A key is feature, owner, kind, ids; `skipToken`          | `[owner, 'dev', story]`; passage 0 with `enabled`                                   | `evidenceKey`; `skipToken`                                                |
| No state reset in an effect                              | The preview was cleared as the stream closed                                        | The session's `key` does it                                               |
| A status is on the page before its message               | The preview's status appeared with its text                                         | One status that stays                                                     |
| A pressed control keeps focus and shows it is busy       | "More Library changes" showed nothing                                               | `pending`                                                                 |
| A model's text carries `dir="auto"`                      | None                                                                                | On recorded texts, previews, differences and document paths               |
| Props are an interface, without `Readonly`               | `Readonly<{…}>`                                                                     | Interfaces                                                                |

### Rules that did not fit

- "`data` before `error`": the panels refuse first on purpose, because a failed read may mean that access was withdrawn (SWB-16).
- "Parsed by a schema": the saved panel choice and the capability answer are checked by hand-written parsers. The package does not depend on Zod, and this issue adds no dependency.
- "A region that shows generated content gets its own boundary": not applied, as in FE-10, since the text is shown plain and nothing parses it. A defect in a panel would still take the player's page with it, in development only.
- "Loading" announces its label unreliably, by the rule's own words, while SWB-16 asks for a polite announcement. The README names the gap.

## Specification impact

| Specification | Disposition | Evidence or decision                                                              |
| ------------- | ----------- | --------------------------------------------------------------------------------- |
| Product       | Unchanged   | A developer's tool; no product page describes its look                            |
| System        | Unchanged   | The same reads under the same access                                              |
| Component     | Changed     | The statements above and the file list                                            |
| Related pages | Changed     | The package README: known gaps; it named end-to-end journeys that no longer exist |

## Plan

Requirements and file list, failing tests, code.

## Verification plan

- **Acceptance criteria:** a refused read removes every panel and leaves the player's screen; a failed read hides the rows and offers a retry; a live stream is not polled.
- **Checks and verification points:** unit tests, types and lint of the package and `apps/web`, `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`.
- **Not assigned here:** the end-to-end journeys, which run on `main` after landing. None opens the workbench.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | not estimated  | not estimated    | 585          | 608            |
| Tests         | not estimated  | not estimated    | 328          | 416            |
| Documentation | not estimated  | not estimated    | 44           | 45             |

Documentation excludes this record and the epic. Without its tests, the package's source went from 1438 to 1415 lines.

## Progress

Built. Next: independent review.

## Verification record

| Check                                                                                                                                                               | Result                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Red run of the first test commit on the unchanged code                                                                                                              | FAIL, 52 of 106 cases, and three spec files because a file did not exist. Most fail because props, results or keys changed shape                                             |
| The new behaviors taken out of the finished code, one at a time: direction, busy button, standing status                                                            | FAIL, each in its own case                                                                                                                                                   |
| Guarantees taken out one at a time: the end of the silence timer, no changes read for a closed panel, no evidence beside a failure, no polling beside a live stream | FAIL, each in its own case; the last two only after a case was added for them                                                                                                |
| Unit tests of story-workbench-web and `apps/web`                                                                                                                    | PASS (130 and one expected failure, SWB-19; 284)                                                                                                                             |
| Types and lint of both                                                                                                                                              | PASS                                                                                                                                                                         |
| `pnpm lint:deps`, `pnpm check:structure`, `lint-rules.integration.ts`                                                                                               | PASS                                                                                                                                                                         |
| `pnpm docs:check`                                                                                                                                                   | FAIL, one case that this branch does not touch: WK-7, an archived item older than two days waits for `pnpm work:prune` since the date changed to 2026-12-25. The others PASS |
| The workbench in a real browser, by keyboard or with a screen reader                                                                                                | NOT RUN                                                                                                                                                                      |
