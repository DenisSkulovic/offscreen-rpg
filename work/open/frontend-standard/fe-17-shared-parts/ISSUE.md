# FE-17 | The button for a further page, the warning before leaving, the notice of a broken region, and a retry that keeps focus exist once and are used by every package

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-17-shared-parts`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

Each of the three parts has one implementation that every web package uses, a failed first read keeps its "Try again" button and the focus on it while it reads again, and the web packages and `apps/web` together hold less code than before.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [design system](../../../../packages/web/design-system/REQUIREMENTS.md) DS-18, DS-41, DS-42 and DS-53 to DS-56; [stories](../../../../packages/web/stories/REQUIREMENTS.md) STW-30 and STW-52; [story-workbench](../../../../packages/web/story-workbench/REQUIREMENTS.md) SWB-16; [admin](../../../../packages/web/admin/REQUIREMENTS.md) ADW-6; [story-play](../../../../packages/web/story-play/REQUIREMENTS.md) SPW-28; [web](../../../../apps/web/REQUIREMENTS.md) WEB-72; the file lists of each; the [web data rule](../../../../.agents/rules/web-data.md#reading).
- **Unchanged and still judged against:** STW-7, LW-12, LW-16, LW-24, ADW-5, ADW-23, SWB-2, SWB-4.

## Allocation

Accepted by the independent boundary review, with the changes that this table now holds.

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
| Showing the failure of a first read until something else takes its place                                                                     | design system; each component; TanStack's own count                 | Design system                                                              | Presentation state of one alert, like the rest of its feedback parts. Without it each of a dozen screens would hold the same state.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| What a refusal means, and when there is something to show                                                                                    | the feature package                                                 | Feature package                                                            | It decides which branch is rendered at all.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

DS-18 names the one hook. A component that renders nothing would satisfy the old sentence and hide the fact.

**Rejected mechanism:** one listener for every click on a link would spare the links their `onNavigate`, but would repeat Next's own decision of which click is a navigation (modifier keys, `target`, `download`).

## Scope

- **In scope:** the four parts and every place that has them by hand in `packages/web` and `apps/web`, and the sample in the web data rule.
- **Out of scope:** the pair "First page" and "Next page" of Usage's accounts (ADW-34), which replaces the page instead of adding to it; lint, types and dependency rules.
- **Known gap that stays:** the browser's Back within the application does not ask; Next 16.5.3 offers no way to hold it.

## The retry that keeps focus

After a failed first read TanStack Query goes back to `pending` with no error, so a branch on `isError` takes the pressed button away. Its count of past failures (`errorUpdateCount`) would keep it, but was rejected: `error` is `null` meanwhile, so a refused read that is read again by itself would be shown as "could not be loaded", and a `select` that throws is not counted. `FirstRead` keeps the failure in the component instead. A refusal is another branch, so it replaces the component, and a later read starts at loading.

## Plan

Requirements, failing tests, code.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                          |
| ------------- | ----------- | --------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No capability changes; what a person sees differently is stated in the component requirements |
| System        | Unchanged   | No guarantee between units changes                                                            |
| Component     | Changed     | The statements and file lists named under Requirements                                        |
| Related pages | Changed     | The design system's README; the sample and sentence in the web data rule                      |

## Verification plan

- **Acceptance criteria:** "Try again" pressed after a failed first read is the same focused button until the answer; a link in the header asks on New story while the Story Prompt holds text, and does not ask when it is empty; a defect in a region is reported once.
- **Checks and verification points:** unit tests, types and lint of the packages touched and of `apps/web`; the design system's browser and story tests; `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`.

## Footprint

| Lines        | Expected added | Expected removed | Actual added | Actual removed |
| ------------ | -------------- | ---------------- | ------------ | -------------- |
| Product code | 150            | 260              | 423          | 497            |
| Stories      | 60             | 0                | 92           | 0              |
| Tests        | 230            | 330              | 616          | 412            |

The numbers are from before the review's corrections. They count every changed line; the failure and loading branches of each read were rewritten. Twelve pictures are new and none changed. Source lines without specs and stories, by unit:

| Unit            | Before | After |
| --------------- | ------ | ----- |
| Design system   | 3583   | 3729  |
| Admin           | 2284   | 2236  |
| Billing         | 432    | 431   |
| Library         | 1070   | 989   |
| Stories         | 2747   | 2682  |
| Story Play      | 2143   | 2126  |
| Story Workbench | 1501   | 1480  |
| `apps/web`      | 1568   | 1582  |
| Together        | 15328  | 15255 |

## Progress

Done. The independent review of the built result asked for one round, which is made: "Try again" now also stays where Query offers old rows as a placeholder (Usage's accounts, the version history); the document and its history now start at loading for another passage; ADW-27 agrees with ADW-6; and the question before leaving New story is true also after a start that is not confirmed. The choice of passage needs no key: its read belongs to the story and does not change with the passage. Usage's accounts lost theirs: a failed page leads only to the first one, which was read.

## Verification record

| Check                                                                                                                                                                                            | Result                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Red run on the unchanged code                                                                                                                                                                    | FAIL as intended: four design-system spec files without their module, DS-18 and DS-42; stories 3 cases and `StoriesUnread`; library 1; admin 2; billing 1; story-play 2; story-workbench 3; `apps/web` 3 |
| Unit tests, types and lint of the design system, admin, billing, library, stories, story-play, story-workbench and `apps/web`                                                                    | PASS                                                                                                                                                                                                     |
| Browser tests of the design system                                                                                                                                                               | PASS (39); the first run failed DS-53 and showed that the focus was lost when the button went before the answer was handled, which is corrected and has its unit case                                    |
| Every story, light and dark, compared with its picture in the pinned image                                                                                                                       | PASS                                                                                                                                                                                                     |
| Built-server suite of `apps/web`                                                                                                                                                                 | PASS (50)                                                                                                                                                                                                |
| End-to-end: beginning a story with the new case for a link away, the first story, Journal and Archive, Control                                                                                   | PASS (14)                                                                                                                                                                                                |
| `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`, `lint-rules.integration.ts`                                                                                                         | PASS                                                                                                                                                                                                     |
| Red run of the review's findings                                                                                                                                                                 | FAIL as intended: admin 1, library 2, stories 1; the keys of the files panel and of a past passage proven by removing them                                                                               |
| Unit tests, types and lint of admin, library, stories, story-play, story-workbench and the design system; the end-to-end cases of beginning, Archive, Journal and Control, after the corrections | PASS                                                                                                                                                                                                     |
| Other end-to-end cases; a screen reader                                                                                                                                                          | NOT RUN                                                                                                                                                                                                  |

## Closure

- **Removed:** both `next-page.tsx`, both `use-leave-warning.ts` and both `use-error-report.ts` with their specs; the hand-written buttons of the journal, the files panel and the spending list; the expected failure of SWB-16 and the open cases of STW-30 and STW-52.
- **Remaining:** the browser's Back within the application does not ask. A link of Control to the very page it stands on still asks, as ADW-23 says of every link.
