# FE-11 | The story archive follows the web rules, in the shape of billing and authn

**Type:** Improvement
**State:** In verification
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-11-library`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

A reader who knows `packages/web/billing` finds everything in `packages/web/library` where they expect it: the page seeds the scope's cache, the screen only reads and arranges, and links, loading and failures are the design system's.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [LW-1 to LW-24](../../../../packages/web/library/REQUIREMENTS.md#required-behavior) and the [file list](../../../../packages/web/library/REQUIREMENTS.md#files). Changed: LW-8 (now verified), LW-10 to LW-14, LW-16, LW-17; new: LW-24.
- **Open questions:** none.

## Scope

- **In scope:** the package, the archive page of `apps/web` that mounts it with its end-to-end case, and three sentences of the web rules.
- **Out of scope:** the document viewer, the archive's API, LW-5 and LW-6 (not built).
- **Investigated source:** the package with its tests, the archive page and its loading page, the design system, the document viewer, the archive's schemas and cursor in Story Play, Next's `Link` and `catchError` as installed.
- **Removed or replaced:** the package's own `Loading`, `ReadFailure` and link classes, the hand-written test for a plain click, the effect in the screen, the empty ids for a document that is not open, the `initial` prop, and the known gap about an empty document in the address.

### Where the package departed

| Rule                                                            | Departure                                                                                       | Now                                                                        |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| The route seeds the cache through `HydrationBoundary`           | The state was a prop, and the screen held the boundary                                          | The page holds the boundary, inside `PageIdentity`                         |
| A key is feature, owner, kind, ids                              | The kind stood last, or was missing                                                             | One key function, in the rule's order                                      |
| A read without its argument uses `skipToken`                    | Empty ids with `enabled: false`                                                                 | `skipToken` in the two factories                                           |
| `data` before `error`                                           | A failed refresh of the passages read as "could not be read"                                    | Its own sentence; the passages stay                                        |
| No effect in a screen; hooks in `hooks/`                        | The latest passage was put in the address by an effect in the screen                            | `use-passage-in-address.ts`, used by `latest-passage.tsx`                  |
| A look and a control exist once                                 | Own frame, title, link classes, loading, failure and "more" button                              | `Page`, `PageHeader`, `TextLink`, `Loading`, `ReadFailure`, `ActionButton` |
| Native features first                                           | A list of modifier keys decided what a plain click is                                           | `onNavigate` of Next's `Link`                                              |
| A pressed control keeps focus                                   | "More documents" and "Older passages" were disabled while reading, and replaced after a failure | One button through the wait and the failure                                |
| A region with generated content has its boundary                | None: a defect in showing a text took the page                                                  | `catchError` around the text of a version (LW-24)                          |
| Generated text carries `dir="auto"`                             | None                                                                                            | On the names of documents and folders                                      |
| Permanent text is a paragraph; a sentence is true in every case | "Erased" was a `status`; a story without passages was "not available"                           | A paragraph; "This story has no passages yet."                             |
| One component per file, props as an interface, bare booleans    | Three components in `read-status.tsx`; `Readonly<{…}>`; `isCurrent`                             | `next-page.tsx`; interfaces; `current`                                     |

### Rules that did not fit

Both sentences are corrected in this issue: a read that is immutable has no refresh that can fail, and choosing another passage or document shows loading, not the old rows dimmed. The rule for boundaries now also says that a boundary reports what it caught.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                                   |
| ------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | [What participants see](../../../../docs/product/storyteller/library-and-workbench.md#what-participants-see) names none of the changes |
| System        | Unchanged   | The reads, their owner tag and their scope are the same                                                                                |
| Component     | Changed     | The requirement set and file list of library-web                                                                                       |
| Related pages | Changed     | The package's README: the loader's answer and the known gaps                                                                           |

## Plan

Requirement, failing test, code, each in its own commits.

## Verification plan

- **Acceptance criteria:** a selection changes only the address, and Back returns to the one before; a refresh that fails takes no passage away; an address with an empty document is not available.
- **Checks and verification points:** unit tests, types and lint of the package and `apps/web`, `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`.
- **Not assigned here:** the end-to-end journeys, which run on `main` after landing.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | not estimated  | not estimated    | 576          | 588            |
| Tests         | not estimated  | not estimated    | 529          | 271            |
| Documentation | not estimated  | not estimated    | 39           | 36             |

Documentation excludes this record and the epic. Without its tests, the package's source went from 1080 to 1070 lines.

## Progress

Built, and approved by an independent review whose findings are corrected. Next: landing.

## Verification record

| Check                                                                                                                                                                      | Result                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Red run of the first test commit on the unchanged code                                                                                                                     | FAIL, 20 cases: LW-12 (refresh), LW-14, LW-17, LW-20 and LW-24 for the reason each names, the others for changed wording or props; five specs, those of LW-13 and LW-16 among them, only because their file did not exist                                                                  |
| Red run of the second test commit: the button of a failed further page keeps focus                                                                                         | FAIL, one case, for that reason                                                                                                                                                                                                                                                            |
| Red run of the review round, on the code before it                                                                                                                         | FAIL, 8 cases for the reason each names: LW-11 (focus on the chosen version), LW-12 (a fixed list read again), LW-13 (both sentences), LW-16 (focus after the last page, twice; a refused further page), LW-24 (the report); the spec of `use-error-report` because its file did not exist |
| Unit tests of library-web and `apps/web`                                                                                                                                   | PASS (109 and 284)                                                                                                                                                                                                                                                                         |
| Types and lint of both                                                                                                                                                     | PASS                                                                                                                                                                                                                                                                                       |
| `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`                                                                                                                | PASS                                                                                                                                                                                                                                                                                       |
| The built page in Chromium against a stand-in API, with a temporary case: the redirect to the latest passage, a click, Enter, Back, Forward, a click for a new tab, 320 px | PASS, before the rebase and `ActionButton`: no page asked again by a selection, no console message. The case is not kept                                                                                                                                                                   |
| The Archive case of `apps/web/e2e/stories/read.spec.ts`, now with Back and Forward, against the whole application                                                          | PASS                                                                                                                                                                                                                                                                                       |
| The other end-to-end journeys                                                                                                                                              | NOT RUN; CI runs them after landing                                                                                                                                                                                                                                                        |
| A person's pass with keyboard and screen reader                                                                                                                            | NOT RUN                                                                                                                                                                                                                                                                                    |
