# FE-09 | The stories pages follow the web rules, in the shape of billing and authn

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-09-stories`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

A reader who knows `packages/web/billing` finds everything in `packages/web/stories` where they expect it, and Home, My stories, New story and the status of a start look and behave like the other pages. Starting a story keeps every guarantee it had.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [STW-1 to STW-53](../../../../packages/web/stories/REQUIREMENTS.md#required-behavior) and the [file list](../../../../packages/web/stories/REQUIREMENTS.md#files). Changed: STW-5, 7, 11, 21, 24, 28, 30, 31, 34, 40, 42, 43, 44; new: STW-52 and STW-53. Unchanged for a start: STW-16 to STW-20, STW-25, STW-49.
- **Open questions:** none.

## Scope

- **In scope:** the package, the pages of `apps/web` that mount it, and the end-to-end and shell cases that expect its words.
- **Out of scope:** other packages, the drafts and the other statements that are not built.
- **Investigated source:** the package with its tests, its pages, the design system, billing, authn and library, and the installed TanStack Query.
- **Removed or replaced:** the package's own page frame, link classes, loading, read failure and "more" button; the server state handed over as a prop; `use-mode-offer.ts`; the throwing loader; the open state of each dialog.

### Where the package departed

| Rule                                                  | Departure                                                                              | Now                                                                                      |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| The route seeds the cache through `HydrationBoundary` | The first page was a prop                                                              | `loadStories`, and the boundary in the page                                              |
| A look and a control exist once                       | Own frame, title, link classes, loading, failure and "more" button                     | `Page`, `PageHeader`, `TextLink`, `ButtonLink`, `Loading`, `ReadFailure`, `ActionButton` |
| Hooks in `hooks/`, one job for a file                 | Seven hooks beside the modules; an effect in a screen; two catalogues in one component | `hooks/`; `use-record-removal.ts`; `reference-catalogue.tsx`                             |
| A button that cannot be pressed says why              | Begin was disabled without a reason                                                    | A blank prompt is explained at the field, which takes the focus                          |
| A failed read can be tried again                      | The start offer and the pickers' catalogues could not                                  | "Try again" in each                                                                      |
| A failed refresh keeps what was read                  | A failed refresh of a catalogue was not shown                                          | A notice above the list                                                                  |
| A pressed control keeps focus                         | The retry, the check and the resend were removed or disabled while they waited         | One button through the wait and the failure                                              |
| A command is sent once                                | Two presses in one turn could send the retry of an opening twice                       | A guard, as for a start                                                                  |
| Unsaved text is not lost silently                     | Closing New story lost the prompt                                                      | The browser asks first (STW-52)                                                          |
| Generated text carries `dir="auto"`                   | None                                                                                   | On titles, names, descriptions and prompts (STW-53)                                      |
| A sentence is true in every case                      | "Your sponsored allowance", also to a paying member                                    | "Your allowance"                                                                         |

### Rules that did not fit

- The height of the two text areas stays in `className`: `Textarea` has no size, and `rows` has no effect on a field that grows with its text.
- "An unexpected failure shows the request's reference" is met by no web package: their problem schemas do not read it.

## Specification impact

| Specification | Disposition | Evidence or decision                                             |
| ------------- | ----------- | ---------------------------------------------------------------- |
| Product       | Unchanged   | No page names the changed words or controls                      |
| System        | Unchanged   | The reads, the start and its record are the same                 |
| Component     | Changed     | The requirement set and file list of stories-web                 |
| Related pages | Changed     | The package's README: the loader, where to start, the known gaps |

## Plan

Requirement, failing test, code, each in its own commits.

## Verification plan

- **Acceptance criteria:** a start is recorded before it is sent and never sent twice; a lost one is sent again only by the participant, with the same key and request; every wait and failure keeps the focus and offers the next step.
- **Checks and verification points:** unit tests, types and lint of the package and `apps/web`, its shell and host tests, `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`.
- **Not assigned here:** the end-to-end journeys that begin no story, which run on `main` after landing.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | not estimated  | not estimated    | 2010         | 1581           |
| Tests         | not estimated  | not estimated    | 2139         | 1661           |
| Documentation | not estimated  | not estimated    | 73           | 71             |

Documentation excludes this record and the epic. Without its tests, the package's source grew from 2323 to 2747 lines, 136 of them for the findings of the review, against the intent of the epic: the new states (a blank prompt, a leave warning, three kinds of retry and stale notice) and props written as interfaces cost more than the shared parts saved.

## Progress

Built, reviewed and corrected. The last corrections were not reviewed. [FE-17](../EPIC.md) builds what STW-30 and STW-52 still mark as not built.

## Verification record

| Check                                                                    | Result                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests before this issue                                             | FAIL, 3 of 199, each only by the 500 ms limit on a busy machine                                                                                                                                                                                                                                 |
| Red run of the test commit, before any code                              | FAIL, 88 cases, and 14 specs whose file did not exist: STW-11, 24, 28, 30, 34, 40, 52 and 53 for the behavior each names, others only for new props, words or places. The specs were committed when the code was already written, because the commit hook lints with types                      |
| Red run of the allowance's words                                         | FAIL, one case of STW-14, for that reason. The end-to-end and shell cases were not run red                                                                                                                                                                                                      |
| Unit tests of stories-web                                                | PASS (249, and 9 todo)                                                                                                                                                                                                                                                                          |
| Unit tests of `apps/web`                                                 | PASS (284, and 1 todo)                                                                                                                                                                                                                                                                          |
| The New Story spec from before this issue, run once against the new code | 29 PASS; 4 FAIL, each on a changed statement or wording (STW-11, the form's name, two messages). All its cases of the record, the client key and the resend pass                                                                                                                                |
| Types and lint of both                                                   | PASS                                                                                                                                                                                                                                                                                            |
| Shell and host tests of the built application in Chromium                | PASS (40) before the review; the shell tests again after its corrections, PASS (25)                                                                                                                                                                                                             |
| `pnpm lint:deps`, `pnpm check:structure`                                 | PASS                                                                                                                                                                                                                                                                                            |
| `lint-rules.integration.ts`                                              | PASS after the rebase onto `59ab6aed41`; not run again after the review, which deleted no file                                                                                                                                                                                                  |
| `pnpm docs:check`                                                        | PASS                                                                                                                                                                                                                                                                                            |
| End-to-end journeys                                                      | PASS (45) before the review for beginning a story, spending, the session and usable pages; beginning and spending again after the last corrections, PASS (9). The others NOT RUN; CI runs them after landing                                                                                    |
| Independent review of the built result, at e2c10eb4e4                    | Accepted, no Critical or High. Medium: a late refusal or arrival did not reach whoever had left (STW-21, STW-49), a check lost the focus after a first read that failed (STW-30), an unavailable Storyteller was not refused at its picker (STW-43). Three Low findings on words. All corrected |
| Red run of the corrections                                               | FAIL, 29 cases: STW-21, 25, 30, 44 and 49 for the reason each names, the rest because the pickers take other props. The case of STW-43 first failed for a wrong status in the test; corrected, it fails without the rule                                                                        |
| Confirming review of the corrections                                     | Accepted, with two corrections: a refusal stood above another start that was ready, and one already read was told again. Two Low findings: no subject on Home, and a refusal left behind shown in either mode. All corrected                                                                    |
| Red run of the last corrections                                          | FAIL, 18 cases: three of STW-21 for the reason each names, the rest because of changed props. The case of STW-48 first failed because the test offered the scripted mode too late; corrected, it fails without the rule                                                                         |
| A person's pass with keyboard and screen reader                          | NOT RUN                                                                                                                                                                                                                                                                                         |
