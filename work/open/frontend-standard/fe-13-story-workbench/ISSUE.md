# FE-13 | Story Workbench follows the web rules, in the shape of billing and authn

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-13-story-workbench`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

A reader who knows `packages/web/billing` finds everything in `packages/web/story-workbench` where they expect it. The panels show loading, failure and controls with the design system's parts, and the live preview of a running attempt arrives. What else the workbench reads, hides and keeps is unchanged.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [SWB-4, SWB-10, SWB-14, SWB-16, SWB-20 and SWB-21](../../../../packages/web/story-workbench/REQUIREMENTS.md#required-behavior), the file list, [WH-29](../../../../packages/web/http/REQUIREMENTS.md#required-behavior), and [API-40](../../../../apps/api/REQUIREMENTS.md), which now says that `ready` comes first. New and not built: SWB-29, what the removed tabs showed and nothing shows now. Unchanged, and proven again: the other statements on access, currency and evidence.
- **Open questions:** when the inspection API discloses again what SWB-29 names, so that SWB-29 can be built. The owner decides; Story Play and this package build it.

## Scope

- **In scope:** the package, in `web-http` the address of an event stream, and in the API the order of the development stream.
- **Out of scope:** other packages, `apps/web`, the focus that is lost when "More Library changes" or "Try again" disappears (FE-17).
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
| Generated content has a boundary; it reports the defect  | None: a defect in a panel took the player's page                                    | `catchError` around the session, with a notice below the player           |
| Browser storage and answers are parsed by a schema       | Hand-written parsers                                                                | Zod schemas                                                               |
| Props are an interface, without `Readonly`               | `Readonly<{…}>`                                                                     | Interfaces                                                                |

### Rules that did not fit

- "`data` before `error`": the panels refuse first on purpose, because a failed read may mean that access was withdrawn (SWB-16).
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
| Product code  | not estimated  | not estimated    | 729          | 650            |
| Tests         | not estimated  | not estimated    | 579          | 445            |
| Documentation | not estimated  | not estimated    | 50           | 48             |

Documentation excludes this record and the epic. Without its tests, the package's source was 1438 lines; the conversion left 1415, and the preview and the boundary added the rest.

## Progress

Built, reviewed and corrected. The review confirmed the corrections and approved the result. Four small corrections it asked for came after the approval and were not reviewed: `ready` comes first, a preview says when its start is missing, SWB-29 names more facts, and an attempt chosen again waits for its stream.

## Verification record

| Check                                                                                                                                                               | Result                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Red run of the first test commit on the unchanged code                                                                                                              | FAIL, 52 of 106 cases, and three spec files because a file did not exist. Most fail because props, results or keys changed shape                                                     |
| The new behaviors taken out of the finished code, one at a time: direction, busy button, standing status                                                            | FAIL, each in its own case                                                                                                                                                           |
| Guarantees taken out one at a time: the end of the silence timer, no changes read for a closed panel, no evidence beside a failure, no polling beside a live stream | FAIL, each in its own case; the last two only after a case was added for them                                                                                                        |
| Unit tests of story-workbench-web and `apps/web`                                                                                                                    | PASS (138 and three expected failures, SWB-16, SWB-19 and SWB-29; 284, `apps/web` before the last corrections)                                                                       |
| Types and lint of both                                                                                                                                              | PASS                                                                                                                                                                                 |
| `pnpm lint:deps`, `pnpm check:structure`, `lint-rules.integration.ts`                                                                                               | PASS                                                                                                                                                                                 |
| `pnpm docs:check`                                                                                                                                                   | PASS                                                                                                                                                                                 |
| Independent review of the built result                                                                                                                              | One High finding: the live preview never arrived. Two Medium: SWB-21 lost what the tabs showed; a defect in a panel took the player's page. All corrected; the lost focus is FE-17's |
| Red run of the corrections                                                                                                                                          | FAIL: WH-29, 1 of 71 cases of web-http; 7 of 136 cases of the workbench, SWB-4, SWB-7 and SWB-10, and the spec of `use-error-report` because its file did not exist                  |
| The stream's attempt let go on a loss, in the finished code                                                                                                         | FAIL, in its own case                                                                                                                                                                |
| Unit tests, types and lint of web-http; unit tests of story-play-web                                                                                                | PASS (71; 257)                                                                                                                                                                       |
| Red run of the last corrections                                                                                                                                     | FAIL: API-40, 2 of 6 cases; SWB-10 and SWB-7, 6 of 141 cases                                                                                                                         |
| Unit tests, types and lint of the API; its integration tests of the development stream and of traced requests                                                       | PASS (311; 9)                                                                                                                                                                        |
| The live preview in the running application                                                                                                                         | NOT RUN: the end-to-end stack runs the release build, which has no workbench                                                                                                         |
| The workbench in a real browser, by keyboard or with a screen reader                                                                                                | NOT RUN                                                                                                                                                                              |
