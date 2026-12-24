# FE-16 | A refused stream opens again, and refusals are typed by the contract

**Type:** Defect and improvement
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-16-refusals-and-streams`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

A page whose event stream was refused, for example during a restart, returns to live changes without a reload. A refusal code that the API adds or renames fails the type check of the web tables. An inspection read is not sent again when the browser reconnects.

## Requirements

- **Kind of change:** requirements change; the refusal tables and the click helpers are maintenance.
- **Requirements built to:** [WH-24, WH-29 to WH-31](../../../../packages/web/http/REQUIREMENTS.md#required-behavior), [SPW-50](../../../../packages/web/story-play/REQUIREMENTS.md), [SWB-7, SWB-23, SWB-28](../../../../packages/web/story-workbench/REQUIREMENTS.md) and [SP-39](../../../../packages/domain/story-play/REQUIREMENTS.md#admitting-a-step). Changed with them: [STW-21](../../../../packages/web/stories/REQUIREMENTS.md#required-behavior). Unchanged and judged against: SPW-13, SPW-24, SPW-26, STW-5, STW-7, STW-8, LW-12, LW-16, ADW-20, ADW-21, SWB-8, SWB-9, SWB-16.
- **Open questions:** none.

## Scope

- **In scope:** the two event streams, the refusal tables of stories, story-play and admin, the three helpers that start a read from a click, and the options of the inspection reads.
- **Out of scope:** the packages' own copies of the read failure (FE-08 to FE-13); Billing's table, because Billing publishes no type of its refusal codes.
- **Removed or replaced:** `read-on-click.ts`, `read-again.ts` and `start-read.ts` with their specs; the API's renaming of Story Play's `invalid_input`, which is `invalid_request` in both now; the statuses of Story Play's codes in the API and in two web packages, which Story Play publishes once.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                  |
| ------------- | ----------- | ------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No wording changes                                                                    |
| System        | Unchanged   | No command is sent again; only reads and event streams are                            |
| Component     | Changed     | Statements above; file lists of web-http, library, stories, story-workbench and admin |
| Related pages | Changed     | The README of web-http                                                                |

## Plan

The four outcomes in this order, each as requirement, failing test, code.

## Verification plan

- **Acceptance criteria:** after a refused answer one read is made, then the stream opens again and what it missed is read; it stays closed after a refused read and after leaving. A trial code fails every typed table.
- **Checks and verification points:** unit tests, types and lint of the touched packages, `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`.
- **Not assigned here:** the browser journeys, which run on `main` after the landing.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | not estimated  | not estimated    | 432          | 269            |
| Tests         | not estimated  | not estimated    | 635          | 125            |
| Documentation | not estimated  | not estimated    | 35           | 25             |

Documentation excludes this record and the epic.

## Progress

Done. The independent review accepted it without a High finding; its corrections are made.

## Verification record

| Check                                                                                                                                  | Result                                             |
| -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Red runs on the unchanged code: WH-24, WH-29 to WH-31, SPW-50, SWB-28; SP-39, SPW-13, STW-21; LW-12, STW-5, STW-8, SWB-16; SWB-23      | FAIL, as each statement names                      |
| A trial code in the published sets of Story Play and Admin                                                                             | All six tables fail the type check                 |
| Unit tests, types and lint of web-http, story-play-web, stories-web, library-web, admin-web, story-workbench-web, Story Play and Admin | PASS                                               |
| Unit tests and types of `apps/web`; types of `apps/api` and its unit tests of story-play and openapi                                   | PASS                                               |
| Story Play integration tests of starting and reading                                                                                   | PASS                                               |
| `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`                                                                            | PASS                                               |
| Streams in a real Chromium against refused, wrong-typed and dropped connections (by the reviewer)                                      | PASS                                               |
| Red run of the corrections: SP-39, SP-150, STW-21; SWB-28 with the read before reopening taken out                                     | FAIL, as each statement names                      |
| Browser journeys                                                                                                                       | NOT RUN here; they run on `main` after the landing |

## Closure

- **Specifications reconciled:** see the specification impact.
- **Accepted:** the server allows two streams of one story to one participant. A third tab on it is refused and tries again every 30 to 60 seconds while it is visible, each time after one read. It becomes live once another tab closes.
- **Remaining:** Billing publishes no type of its refusal codes, so its web table is still keyed by text.
