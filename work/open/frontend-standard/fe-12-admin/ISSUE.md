# FE-12 | Admin follows the web rules, and one press changes an account once

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-12-admin`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

A reader who knows `packages/web/billing` finds everything in `packages/web/admin` where they expect it. An operator who presses twice sends one change, sees the figures again after an unclear answer, and is told what a form still needs.

## Requirements

- **Kind of change:** requirements change; the file moves before it are maintenance.
- **Requirements built to:** [ADW-5, ADW-10, ADW-13 to ADW-15, ADW-17, ADW-20, ADW-21, ADW-23, ADW-24, ADW-27 to ADW-29 and ADW-34 to ADW-36](../../../../packages/web/admin/REQUIREMENTS.md#required-behavior), and its file list. Unchanged: [accounts and spending](../../../../docs/product/experience/operator-accounts-and-spending.md), [operator authority](../../../../docs/product/policies/operator-authority.md), WEB-14 and WEB-16 to WEB-18.
- **Open questions:** none.

## Scope

- **In scope:** `packages/web/admin`.
- **Out of scope:** the features view and commands (ADW-25, ADW-26), which wait for Admin; the design system and the pages of `apps/web`, which need no change.
- **Investigated source:** the package with its tests, the Control pages, the design system, `web-http`, the session scope's defaults and Admin's schemas.
- **Removed or replaced:** the package's own local time, loading and read failure; hand-written page frames, titles, links and regions; `account-href.ts`, now part of `address.ts`; the three booleans and the raw mutation each change was described by.

### Where the package departed

| Rule                                                                    | Departure                                                                              | Now                                                                                             |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Hooks in `hooks/`, one component a file, thin screens                   | Hooks in three places; three files with several components; a list screen of 143 lines | `hooks/`; a part for each component; both screens only arrange                                  |
| One parser for a route's query                                          | The filter was read and written inside the screen                                      | `address.ts`                                                                                    |
| A command is guarded before React has rendered                          | Two presses in one turn sent two changes with two identities                           | One press, one change (ADW-28)                                                                  |
| After an unknown outcome, read again                                    | Nothing was read                                                                       | The figures are read again; the frozen command and its retry stay (ADW-21)                      |
| The end of the scope stops its commands                                 | The signal was ignored                                                                 | It cancels a change (ADW-28)                                                                    |
| One status, never several booleans                                      | `locked`, `pending`, `canStart` and a raw mutation                                     | One state of the change, one answer to whether a new one may start                              |
| Submit stays enabled; say why it is not                                 | Disabled until complete, without a word                                                | Pressing says what is missing and focuses it; a closed form says when it opens (ADW-14, ADW-17) |
| A pressed control keeps focus                                           | Native `disabled` on five buttons                                                      | `pending`                                                                                       |
| A changed page keeps the old rows, dimmed                               | A placeholder, and the button vanished                                                 | The page before stays (ADW-34)                                                                  |
| An instant only through the shared part, and the shared parts of a page | Own copies                                                                             | The design system's                                                                             |
| Permanent text is a paragraph; a person's text has its own direction    | `role="status"` on nine sentences; no `dir`                                            | Paragraphs; `dir="auto"` on names and reasons                                                   |

### Rules that did not fit

- **"Seeded by the route".** Not here: every read is audited and nothing is kept after the screen closes (ADW-29), and a server read would sit in the router's cache.
- **"On a conflict, keep what the person typed".** ADW-22 empties the draft when the limit's version changed, so that an amount decided against old figures is typed again. The guarantee stays.
- **"Do not copy a prop into state".** The filter field holds what is typed, because Next moves the address a moment later. Deriving it loses characters or misses Back.
- **ActionButton** fits none of these buttons: the outcome of a change takes the focus, holds the retry and outlives the button's form, and a refresh is a read.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                           |
| ------------- | ----------- | ---------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | It asks for outcomes shown as they are and an ordinary confirmation; neither names the wording |
| System        | Unchanged   | No guarantee between units changes                                                             |
| Component     | Changed     | `packages/web/admin/REQUIREMENTS.md`: the statements above, the folders and the file list      |
| Related pages | Unchanged   | The package README's map and known gaps are still true                                         |

## Plan

File list, moves with green tests, one state for a change with green tests; then requirement, failing test, code.

## Verification plan

- **Acceptance criteria:** two presses in one turn send one change; after a lost answer the figures are read once and nothing is sent again; a retry sends the identical command; an incomplete form sends nothing and focuses its first problem.
- **Checks and verification points:** unit tests, types and lint of the package and `apps/web`, `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`.
- **End to end:** the journeys of Control, once, on the final code.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | not estimated  | not estimated    | 1397         | 1057           |
| Tests         | not estimated  | not estimated    | 1210         | 561            |
| Documentation | not estimated  | not estimated    | 59           | 49             |

Documentation excludes this record and the epic. The source grew from 1943 to 2283 lines, against the aim of fewer: the messages at each field with their focus, the guard and the closed form's sentence are new, the structure gate wanted the forms in smaller components, and the shared parts saved less than their titles and placeholders cost.

## Progress

Built, reviewed, corrected and confirmed.

The review found two High defects that stood before this issue: an open freeze dialog sent the opposite of what it said when a re-read changed the state, and Control's links dropped the retry of an unclear change without asking. Both are corrected, with its Medium and Low findings. One is met another way: "First page" and "Next page" stay, unavailable but focusable, where they lead nowhere, so the focus never has to move to the list. The spending by scope had the same fault and has the same answer. Back within Control is not asked, since Next cannot hold it ([known gap](../../../../packages/web/admin/README.md#known-gaps)).

## Verification record

| Check                                                                                                                                        | Result                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Red run on the unchanged code: the statements above                                                                                          | FAIL, 33 cases for the reason each names; two presses really sent two changes. `reason-field.spec.tsx` because its file did not exist                                                                                                    |
| The draft's own refusal while a change is in doubt, removed from the finished code                                                           | FAIL in its ADW-21 case                                                                                                                                                                                                                  |
| Red run for the review's findings, on the code before the corrections                                                                        | FAIL, 25 cases, and `control-link.spec.tsx` because its file did not exist                                                                                                                                                               |
| Unit tests of admin-web and `apps/web`                                                                                                       | PASS (187, 284)                                                                                                                                                                                                                          |
| Types and lint of both                                                                                                                       | PASS                                                                                                                                                                                                                                     |
| `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`                                                                                  | PASS                                                                                                                                                                                                                                     |
| Integration tests of the built `apps/web` in Chromium, before the forms were split into smaller components                                   | PASS (56: 11 in Vitest and 45 in Playwright)                                                                                                                                                                                             |
| The built Control pages in Chromium against a stand-in API, with a temporary case, before that split too                                     | PASS: filter in the address, first problem focused, confirmation focused, a double click sends once, the pressed button keeps the focus, the frozen retry and the freeze by keyboard; no hydration or policy error. The case is not kept |
| End-to-end journeys of Control and its pages at 320 px and 200 % zoom, on the corrected code                                                 | PASS (8)                                                                                                                                                                                                                                 |
| A lost answer, both links declined, a second lost answer and a retry that saves, in the whole application in Chromium, with a temporary case | PASS; not kept                                                                                                                                                                                                                           |
| `scripts/repo-tools/lint-rules.integration.ts`                                                                                               | PASS (33)                                                                                                                                                                                                                                |
| Confirming review at e0f5db798a                                                                                                              | Accepted; its Medium finding (an unfreeze whose effect changed while its dialog was open) corrected test-first: FAIL, one write sent, then 188 PASS                                                                                      |
| A person's pass with keyboard and screen reader                                                                                              | NOT RUN                                                                                                                                                                                                                                  |
