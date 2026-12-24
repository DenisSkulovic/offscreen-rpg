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
- **Requirements built to:** [LW-1 to LW-24](../../../../packages/web/library/REQUIREMENTS.md#required-behavior) and the [file list](../../../../packages/web/library/REQUIREMENTS.md#files). Changed: LW-10, LW-12, LW-13, LW-14, LW-16, LW-17; new: LW-24.
- **Open questions:** the sentences under [Rules that did not fit](#rules-that-did-not-fit), for the owner of the web rules.

## Scope

- **In scope:** the package, and the archive page of `apps/web` that mounts it.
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

- **"A component that shows remote data has a state for populated while a refresh failed"** has no case for the documents, a version and its history: they cannot change, so they are never refreshed. Only the passages have it. The rule could say "unless the read never goes stale".
- **"Changing a page or filter keeps the old rows, dimmed"** does not suit choosing another passage: the old documents would stand under the new passage's name (LW-11, LW-15). It is a different selection, not a filter.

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
| Product code  | not estimated  | not estimated    | 515          | 584            |
| Tests         | not estimated  | not estimated    | 392          | 247            |
| Documentation | not estimated  | not estimated    | 30           | 28             |

Documentation excludes this record and the epic. Without its tests, the package's source went from 1080 to 1013 lines.

## Progress

Built. Next: the independent review.

## Verification record

| Check                                                                                                                                                                      | Result                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Red run of the first test commit on the unchanged code                                                                                                                     | FAIL, 20 cases: LW-12 (refresh), LW-14, LW-17, LW-20 and LW-24 for the reason each names, the others for changed wording or props; five specs, those of LW-13 and LW-16 among them, only because their file did not exist |
| Red run of the second test commit: the button of a failed further page keeps focus                                                                                         | FAIL, one case, for that reason                                                                                                                                                                                           |
| Unit tests of library-web and `apps/web`                                                                                                                                   | PASS (106 and 284)                                                                                                                                                                                                        |
| Types and lint of both                                                                                                                                                     | PASS                                                                                                                                                                                                                      |
| `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`                                                                                                                | PASS                                                                                                                                                                                                                      |
| The built page in Chromium against a stand-in API, with a temporary case: the redirect to the latest passage, a click, Enter, Back, Forward, a click for a new tab, 320 px | PASS, before the rebase and `ActionButton`: no page asked again by a selection, no console message. The case is not kept, so LW-8 stays marked unverified                                                                 |
| End-to-end journeys                                                                                                                                                        | NOT RUN: they need the whole application; CI runs them after landing                                                                                                                                                      |
| A person's pass with keyboard and screen reader                                                                                                                            | NOT RUN                                                                                                                                                                                                                   |
