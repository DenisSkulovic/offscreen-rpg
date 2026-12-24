# FE-17 | The button for a further page, the warning before leaving, the notice of a broken region, and a retry that keeps focus exist once and are used by every package

**Type:** Improvement
**State:** In progress
**Blocked:** the independent boundary review of the [allocation](#allocation); FE-13 lands before the build
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-17-shared-parts`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

Each of the three parts has one implementation that every web package uses, a failed first read keeps its "Try again" button and the focus on it while it reads again, and the web packages and `apps/web` together hold less code than before.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** to be written after the boundary review. [Design system](../../../../packages/web/design-system/REQUIREMENTS.md): Owns, DS-18, DS-19, DS-42, the file list and three new statements. [Stories](../../../../packages/web/stories/REQUIREMENTS.md) STW-30 and STW-52, and Story Workbench SWB-16, lose their "not built". [Web](../../../../apps/web/REQUIREMENTS.md) gains that the header's links ask. The file lists of admin, library, stories and story-workbench lose their files.
- **Unchanged and still judged against:** STW-7, LW-12, LW-16, LW-24, SPW-28, ADW-5, ADW-6, ADW-23, SWB-4.

## Allocation

Checked against the Owns of the [design system](../../../../packages/web/design-system/REQUIREMENTS.md), [web-http](../../../../packages/web/http/REQUIREMENTS.md) and [authn-web](../../../../packages/web/authn/REQUIREMENTS.md), and against the dependency rules `web-peer-isolation`, `web-http-leaf` and `design-system-leaf`.

| Responsibility                                                                                                                               | Candidate units                                                     | Owner                                                                      | Reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The button that reads one more page of a list: its wait, its failure, and where the focus goes when the last page removes it                 | design system; web-http; each feature package, as today             | Design system                                                              | Its Owns covers it: an accessible, product-neutral primitive, composed of its ActionButton. The caller supplies the wording and the read. web-http knows no React. A copy for each package is the state to end.                                                                                                                                                                                                                                                                                                                                               |
| Which read has a further page, its wording, and what stays on the screen when it fails                                                       | the feature package                                                 | Feature package                                                            | Facts of its own list.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Asking before a page is left while something on it would be lost: the browser's question, the question of a link, and what is currently held | design system; authn-web; web-http; `apps/web`; a new package       | Design system, **with its Owns and DS-18 extended**                        | No unit owns it today. It is interaction behavior without a product noun, and its wording comes from the caller. Every feature package and `apps/web` may import the design system. It needs no Next import: the function takes any event that can be prevented. authn-web owns the session's private state, not unsaved input, and `web-peer-isolation` bars feature packages from importing it. web-http knows no React. A package cannot import `apps/web`. A new package would hold one file of about 35 lines and need a change of the dependency rules. |
| When something would be lost, and the sentence that says so                                                                                  | the feature package                                                 | Feature package: stories for the Story Prompt, admin for a change in doubt | Facts of its own form or command.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| That a link asks                                                                                                                             | the package or app that renders the link                            | admin, stories, `apps/web` for the header                                  | Each owns its links and passes the shared function to `onNavigate` of `next/link`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| The notice in place of a broken region, which hands the defect to the browser once                                                           | design system; `apps/web` telemetry; each feature package, as today | Design system                                                              | An alert with the caller's title, like ReadFailure. It calls the native `window.reportError` and knows no telemetry.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Catching the defect, and which region it covers                                                                                              | the feature package                                                 | Feature package                                                            | `catchError` comes from `next/error`, which the design system may not import (DS-39).                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Sending a reported defect to the server                                                                                                      | `apps/web`                                                          | `apps/web`, unchanged                                                      | Its listener for unhandled errors already does this.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Keeping "Try again" on the screen while a failed first read is read again                                                                    | each component that shows the read                                  | Unchanged: no shared code                                                  | One condition on what TanStack Query already counts. The [web data rule](../../../../.agents/rules/web-data.md#reading) states the pattern.                                                                                                                                                                                                                                                                                                                                                                                                                   |

**The point to judge first:** DS-18 says that the design system exports no hook. The warning needs one, so DS-18 would name it as the only one. A component that renders nothing would satisfy the sentence and hide the fact.

**Rejected mechanism:** one listener for every click on a link would spare the links their `onNavigate`, but would repeat Next's own decision of which click is a navigation (modifier keys, `target`, `download`).

## Scope

- **In scope:** the four parts and every place that has them by hand in `packages/web` and `apps/web`, and the sample in the web data rule.
- **Out of scope:** the pair "First page" and "Next page" of Usage's accounts (ADW-34), which replaces the page instead of adding to it; lint, types and dependency rules.
- **Known gap that stays:** the browser's Back within the application does not ask; Next 16.5.3 offers no way to hold it.

## The retry that keeps focus

Checked in the installed `@tanstack/query-core` 5.107.1, by its source and by a throwaway probe outside the repository.

| Case                                                              | `errorUpdateCount` | Shown by the new condition                                        |
| ----------------------------------------------------------------- | ------------------ | ----------------------------------------------------------------- |
| Automatic retry before the first failure is final                 | 0                  | Loading, as now                                                   |
| Failed for good                                                   | 1                  | The failure                                                       |
| "Try again" pressed; `status` is `pending`, `error` is `null`     | 1                  | The failure, its button pending; the same element keeps the focus |
| That retry cancelled                                              | 1                  | The failure                                                       |
| `resetQueries`, another key, a new session scope, a disabled read | 0                  | Loading, as now                                                   |
| The screen left and opened again after a failure, while it reads  | 1                  | The failure, pending; until now loading                           |
| A later refresh fails, or fails and then succeeds                 | stays above 0      | Not reached: `data` comes first                                   |
| `select` throws                                                   | 0                  | Loading for ever. No read has a `select` today                    |

It holds, with three conditions for the build:

- The count is never set back by a success, so it may be asked only where there is no `data`. The places that refuse before they look at `data` (`files-panel.tsx`, `home-screen.tsx`, `my-stories-screen.tsx`) keep `isError` for that and add the count only for a read without data.
- `error` is `null` during the retry, so a branch that reads its code (`isUnavailable`, `isNotAvailable`) does not match meanwhile. A refused read that is read again by itself, as on return to the window, then shows "could not be loaded" for a moment where it showed loading.
- The rule says that a `select` that throws is not counted.

## Plan

After the boundary review and the landing of FE-13: requirements, failing tests, code, one part after another. SWB-16 hides the earlier rows on any failure; for a failed further page they would stay, as STW-7 and LW-16 have it, and that sentence changes first.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                          |
| ------------- | ----------- | --------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No capability changes; what a person sees differently is stated in the component requirements |
| System        | Unchanged   | No guarantee between units changes                                                            |
| Component     | To change   | The statements and file lists named under Requirements                                        |
| Related pages | To change   | The design system's README; the sample and sentence in the web data rule                      |

## Verification plan

- **Acceptance criteria:** "Try again" pressed after a failed first read is the same focused button until the answer; a link in the header asks on New story while the Story Prompt holds text, and does not ask when it is empty; a defect in a region is reported once.
- **Checks and verification points:** unit tests, types and lint of the packages touched and of `apps/web`; the design system's browser and story tests; `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`.

## Footprint

| Lines        | Expected added | Expected removed | Actual added | Actual removed |
| ------------ | -------------- | ---------------- | ------------ | -------------- |
| Product code | 150            | 260              |              |                |
| Stories      | 60             | 0                |              |                |
| Tests        | 230            | 330              |              |                |

The expected removals count FE-13's `use-error-report.ts` and its spec.

## Progress

The allocation is written and waits for its independent boundary review. Nothing is built.
