# FE-06 | The host application behaves well around every page

**Type:** Improvement
**State:** In verification
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-06-shell`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

A page that is slow or fails keeps the header around it. A keyboard user can skip the header. Private pages ask not to be indexed. An error raised before a page is interactive is reported. A missing heading or landmark fails the end-to-end page check.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [WEB-24, WEB-32, WEB-51 and WEB-65 to WEB-70](../../../../apps/web/REQUIREMENTS.md#required-behavior).
- **Open questions:** none.

## Scope

- **In scope:** `apps/web`: the layouts, loading and error pages, response headers, browser error reports and the end-to-end page check.
- **Out of scope:** the screens in `packages/web`; HSTS, which is the release gateway's; an icon and a sharing picture, which are art direction; converting the public pages, the error page and the not-found page to the shared parts, which changes no behavior.
- **Investigated source:** Next 16.5.3, its documentation and its installed router; the image build in `infra/images`.
- **Removed or replaced:** the error listeners in `BrowserReports`, now started by `instrumentation-client.ts`.

## Decisions

- **No `deploymentId`.** Next already compares the build identity of every navigation answer with the one the tab was opened under, and loads the whole document when they differ. Each build has its own random identity. WEB-69 requires this and a case proves it by replacing the server under an open tab. A `deploymentId` would replace that comparison with the same one, and would need a build argument in the image. Next does not serve old files by it, so it would not help a tab that loads a part of a page on demand; no page does that today. FE-07 must consider it if it adds such parts.
- **A loading page in each folder that has a page and further pages below it.** Next shows a loading page again only when the address changes below its folder. One file for the whole area left the click from My stories to New story silent.
- **The loading pages sit below the layouts.** The layouts check access first, so a signed-out visitor still gets 307 and a refused operator 404 (WEB-65).
- **The skip link leads to an element around the page's main region,** because the main regions are in the packages and have no common id.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                      |
| ------------- | ----------- | ----------------------------------------------------------------------------------------- |
| Product       | Unchanged   | [Accessibility](../../../../docs/product/policies/accessibility.md) already asks for this |
| System        | Unchanged   | No guarantee between units changes                                                        |
| Component     | Changed     | `apps/web/REQUIREMENTS.md`: WEB-24, WEB-32, WEB-51, WEB-65 to WEB-70, the file list       |
| Related pages | Changed     | `apps/web/README.md`, and `apps/web/e2e/README.md`: sign-in, a past passage and Control   |

## Owed by the packages

| Where                                                           | What                                                            | Package                 |
| --------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------- |
| An account in Control                                           | A table that scrolls sideways cannot be reached by keyboard     | `design-system` (Table) |
| Control while it loads (`ControlLoading`)                       | No level-one heading                                            | `admin` (FE-12)         |
| A story while its first read is pending or failed (`NowScreen`) | No level-one heading                                            | `story-play` (FE-10)    |
| The notice of an ended session (`OwnerScope`)                   | No level-one heading, and no main region while the page reloads | `authn` (FE-08)         |

The page check found the first and lists it by its owner in `e2e/pages/usable.spec.ts`; the case fails once the table is corrected, until the entry is removed. The others are states the check does not open; they were found by reading.

## Plan

Requirement, failing test, code; then the page check, judged by pages that break one rule each.

## Verification plan

- **Acceptance criteria:** on the built server, a click shows a loading page under the header; a failed page keeps the header and recovers; access answers keep their status.
- **Checks and verification points:** web unit tests, types and lint, the built-server suite, the end-to-end cases, `pnpm check:structure`, `pnpm docs:check`.
- **Not assigned here:** a person's pass with a screen reader; browsers other than Chromium.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | not estimated  | not estimated    | 108          | 34             |
| Tests         | not estimated  | not estimated    | 526          | 78             |
| Documentation | not estimated  | not estimated    | 126          | 28             |

## Progress

Built. Next: independent code review.

## Verification record

| Check                                                                                                 | Result                                                           |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Red run on the unchanged code: WEB-24, WEB-51, WEB-66, WEB-67, WEB-68, WEB-70                         | FAIL, as each statement names                                    |
| Red run by mutation, reverted: WEB-65 (a loading page above the layouts), WEB-69 (one build identity) | FAIL: 200 instead of 307 and 404; the tab keeps the old document |
| Red run of the page check with its old filter                                                         | FAIL, 5 of 6: every broken page reads as clean                   |
| `apps/web` unit tests, types, lint, dependency rules                                                  | PASS (282 tests)                                                 |
| Built server                                                                                          | PASS (49 cases)                                                  |
| End-to-end cases                                                                                      | PASS (59 cases)                                                  |
| `pnpm check:structure`, `pnpm docs:check`                                                             | PASS                                                             |
| A person's pass with a screen reader                                                                  | NOT RUN                                                          |
