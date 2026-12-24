# FE-10 | Story Play follows the web rules, in the shape of billing and authn

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-10-story-play`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

A reader who knows `packages/web/billing` finds everything in `packages/web/story-play` where they expect it. The three reading pages are built from the design system, a passage reads as paragraphs, and nothing that arrives moves the text or the options under the reader's finger. The paid commands keep every guarantee.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [SPW-1, SPW-12, SPW-15, SPW-16, SPW-20, SPW-24, SPW-27, SPW-28, SPW-34, SPW-35, SPW-40, SPW-45, SPW-47, SPW-48, SPW-51 and SPW-52](../../../../packages/web/story-play/REQUIREMENTS.md#required-behavior) and the file list. Unchanged, and proven again: the other statements on commands and on the change stream.
- **Open questions:** none here. The contract does not name a story's language; the epic holds that decision.

## Scope

- **In scope:** the package; in `apps/web` the page of a story, which now seeds the cache, and the end-to-end texts that changed.
- **Out of scope:** the API, other packages, loading and error files of `apps/web/app`.
- **Investigated source:** the package with its tests, billing and authn, the design system, `web-http`, the story routes of the API, and the end-to-end journeys that read a story.
- **Removed or replaced:** `story-keys.ts`, `story-refusal.ts`, `illustration-request.ts`, `live/`, and the components `journal-content`, `paid-button`, `passage-content`, `past-passage`, `story-alerts`, `story-header` and `story-refused`.

### Where the package departed

| Rule                                                 | Departure                                                                   | Now                                                                                                                                                                             |
| ---------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Same folders, one component or hook per file         | Hooks in `src/`, `live/` and components                                     | `hooks/`, `screens/`, `components/`, `queries.ts`, `address.ts`                                                                                                                 |
| The route seeds the cache; server data has one owner | The first view was a prop; a refusal had a second cache entry of its own    | `HydrationBoundary`; the view the page was rendered with is used only where the browser has read nothing; a bare marker keeps a refusal until the browser reads the story again |
| One parser for a route's values                      | The screen checked the passage number itself                                | `readPassageNumber`                                                                                                                                                             |
| Every state of a read; "Try again" reads again       | One sentence for every outage; a failed older page read as a failed journal | Not loaded, not refreshed and older passages not loaded are three sentences                                                                                                     |
| One status, never several booleans                   | `blocked`, `pending`, `checking` and a record beside them                   | One `CommandStatus`; an illustration request has its own                                                                                                                        |
| A press sends one command                            | Nothing stopped a second press of an illustration in the same tick          | A guard, released once the story is read again                                                                                                                                  |
| A pressed control keeps focus                        | Native `disabled` on the pressed option, retry, check and illustration      | `pending`                                                                                                                                                                       |
| Nothing that arrives moves the reader                | Notices, the step's state and the picture stood above the options           | All of them stand below the options                                                                                                                                             |
| One `main` and `h1` in every state                   | None while a story was loading or could not be read                         | `Page` and `PageHeader` on all three pages                                                                                                                                      |
| Parts of the design system                           | Own frame, links, alerts, loading and failure texts                         | The shared parts, `ActionButton` for the illustration                                                                                                                           |
| A person's or model's text has its own direction     | No `dir`; one block of text                                                 | `dir="auto"` on each paragraph, title, option and risk                                                                                                                          |

### Rules that did not fit

"A region that shows long or generated content gets its own boundary" ([stack web](../../../../.agents/rules/stack-web.md)) is not applied to a passage: it is split and shown as plain text, with no parser that could throw, and the shell's error page holds what is left. [Web data](../../../../.agents/rules/web-data.md) speaks of one parser for a route's search parameters and says nothing of a path parameter; this package treats both alike.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                                |
| ------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | [Reading and choosing](../../../../docs/product/experience/reading-and-choosing.md) names neither the changed wording nor the order |
| System        | Unchanged   | No guarantee between units changes                                                                                                  |
| Component     | Changed     | The statements above and the file list                                                                                              |
| Related pages | Changed     | The package README: live region, loader and known gaps                                                                              |

## Plan

Requirements and file list, file moves with green tests, failing tests, code.

## Verification plan

- **Acceptance criteria:** a press sends one request; after a lost answer the story is read once and nothing is sent again; a refused story does not come back with a restored page; the text and options stay where they are when a picture, a notice or a passage arrives.
- **Checks and verification points:** unit tests, types and lint of the package and `apps/web`, `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`, and the end-to-end cases that read a story.
- **Not assigned here:** the other end-to-end cases, which run on `main` after landing.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | not estimated  | not estimated    | 1112         | 1088           |
| Tests         | not estimated  | not estimated    | 1176         | 987            |
| Documentation | not estimated  | not estimated    | 66           | 72             |

Documentation excludes this record and the epic. The package's own source went from 2112 to 2143 lines: the conversion left 2065, and the corrections of the review added the rest.

## Progress

Built, reviewed and corrected. The corrections were not reviewed.

The epic's finding on the cursor of a story's document list was looked into and not built: it is a change to the API's contract, in Story Play and `apps/api`.

## Verification record

| Check                                                                                                                                                                                                                                              | Result                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Red run of the final tests on the unchanged code                                                                                                                                                                                                   | FAIL, 71 of 212 cases in 21 of 31 files. Four files as a whole because a file or an export was missing; the command cases because the hook's result changed shape; the screens and parts for the reason each names                                                        |
| Guarantees removed from the finished code, one at a time: both press guards, the kept refusal, the read after an unknown outcome, the kept record, the fresh read of a check, the cancelled older read, the wait for the reread, the closed stream | FAIL, each in its own case                                                                                                                                                                                                                                                |
| Unit tests of story-play-web and `apps/web`                                                                                                                                                                                                        | PASS (255, 284)                                                                                                                                                                                                                                                           |
| Types and lint of both                                                                                                                                                                                                                             | PASS                                                                                                                                                                                                                                                                      |
| `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`                                                                                                                                                                                        | PASS                                                                                                                                                                                                                                                                      |
| End-to-end, scripted model, before the rebase onto a3fc795a93: the first story, reading, continuing, usable pages                                                                                                                                  | 39 of 40 PASS, every story case among them. FAIL: `Control, an account, is usable at 200 % zoom`. The API answered `GET /api/admin/me` with 503 while other Control reads ran; this branch changes neither Admin nor the API. Not run again; the cause is not established |
| End-to-end after that rebase: every story case and the first story                                                                                                                                                                                 | PASS (15)                                                                                                                                                                                                                                                                 |
| Independent review of the built result, at 096ae29ee9                                                                                                                                                                                              | Two High findings: a rendered page was ordered against a read by two clocks, and a doubt stayed on the screen after it was settled. Four Medium, two Low. All confirmed and corrected                                                                                     |
| Red run of the corrections                                                                                                                                                                                                                         | FAIL, 26 of 243 cases, and `queries.spec.ts` as a whole because the refusal option was missing; some only because an argument or a field was renamed                                                                                                                      |
| Each correction of the cache and of the doubt broken once in the finished code                                                                                                                                                                     | FAIL, each in its own case                                                                                                                                                                                                                                                |
| `lint-rules.integration.ts`                                                                                                                                                                                                                        | PASS (33)                                                                                                                                                                                                                                                                 |
| End-to-end after the corrections: every story case, the first story, usable pages                                                                                                                                                                  | PASS (47), the Control case that failed before included; the story cases again on the final code, PASS (15)                                                                                                                                                               |
| Confirming review at e759f916a3                                                                                                                                                                                                                    | Approved; its two Low findings (the life of a refusal, access that returned) corrected test-first, 2 cases FAIL before, 257 PASS after                                                                                                                                    |
| A person's pass with keyboard and screen reader                                                                                                                                                                                                    | NOT RUN                                                                                                                                                                                                                                                                   |
