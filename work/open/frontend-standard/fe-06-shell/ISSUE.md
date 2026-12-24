# FE-06 | The host application behaves well around every page

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-06-shell`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

A page that is slow or fails keeps the header around it. A keyboard user can skip the header. Private pages ask not to be indexed. An error raised before a page is interactive is reported. A missing heading or landmark fails the end-to-end page check.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [WEB-24, WEB-32, WEB-51 and WEB-65 to WEB-70](../../../../apps/web/REQUIREMENTS.md#required-behavior), [DS-19 and DS-51](../../../../packages/web/design-system/REQUIREMENTS.md#required-behavior), [ADW-27](../../../../packages/web/admin/REQUIREMENTS.md#required-behavior).
- **Open questions:** none.

## Scope

- **In scope:** `apps/web`: the layouts, loading and error pages, response headers, browser error reports and the end-to-end page check; the design system's Table and the loading view of Control, which that check and WEB-66 needed corrected.
- **Out of scope:** the screens in `packages/web`; HSTS, which is the release gateway's; an icon and a sharing picture, which are art direction; converting the public pages, the error page and the not-found page to the shared parts, which changes no behavior.
- **Investigated source:** Next 16.5.3, its documentation and its installed router; the image build in `infra/images`.
- **Removed or replaced:** the error listeners in `BrowserReports`, now started by `instrumentation-client.ts`.

## Decisions

- **No `deploymentId`.** Next already compares the build identity of every navigation answer with the one the tab was opened under, and loads the whole document when they differ. Each build has its own random identity. WEB-69 requires this and a case proves it by replacing the server under an open tab. A `deploymentId` would replace that comparison with the same one, and would need a build argument in the image. Next does not serve old files by it, so it would not help a tab that loads a part of a page on demand; no page does that today. FE-07 must consider it if it adds such parts.
- **A loading page in each folder that has a page and further pages below it.** Next shows a loading page again only when the address changes below its folder. One file for the whole area left the click from My stories to New story silent.
- **The loading pages sit below the layouts.** The layouts check access first, so a signed-out visitor still gets 307 and a refused operator 404 (WEB-65).
- **The skip link leads to an element around the page's main region,** because the main regions are in the packages and have no common id. That element does not take the focus itself: it would take it from every click on text.
- **A wide table is a named region with a stop for Tab only while it scrolls.** Only the browser can measure that, so Table is a client module now. Base UI's Scroll Area does the same without a name and draws its own scrollbar.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | [Accessibility](../../../../docs/product/policies/accessibility.md) already asks for this                           |
| System        | Unchanged   | No guarantee between units changes                                                                                  |
| Component     | Changed     | `apps/web`: WEB-24, WEB-32, WEB-51, WEB-65 to WEB-70, the file list; `design-system`: DS-19, DS-51; `admin`: ADW-27 |
| Related pages | Changed     | `apps/web/README.md`, and `apps/web/e2e/README.md`: sign-in, a past passage and Control                             |

## Owed by the packages

| Where                                                           | What                                                            | Package              |
| --------------------------------------------------------------- | --------------------------------------------------------------- | -------------------- |
| A story while its first read is pending or failed (`NowScreen`) | No level-one heading                                            | `story-play` (FE-10) |
| The notice of an ended session (`OwnerScope`)                   | No level-one heading, and no main region while the page reloads | `authn` (FE-08)      |

These are states the page check does not open; they were found by reading.

## Plan

Requirement, failing test, code; then the page check, judged by pages that break one rule each.

## Verification plan

- **Acceptance criteria:** on the built server, a click shows a loading page under the header; a failed page keeps the header and recovers; access answers keep their status.
- **Checks and verification points:** web unit tests, types and lint, the built-server suite, the end-to-end cases, `pnpm check:structure`, `pnpm docs:check`.
- **Not assigned here:** a person's pass with a screen reader; browsers other than Chromium.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | not estimated  | not estimated    | 170          | 39             |
| Tests         | not estimated  | not estimated    | 627          | 79             |
| Documentation | not estimated  | not estimated    | 146          | 46             |

## Progress

Done. The independent review accepted the result without a High finding. Its corrections are made: the focus after a click on text, the case of a late failure, the rule about loading pages, the keyboard access of a wide table and the heading of the Control loading view.

## Verification record

| Check                                                                                                 | Result                                                           |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Red run on the unchanged code: WEB-24, WEB-51, WEB-66, WEB-67, WEB-68, WEB-70                         | FAIL, as each statement names                                    |
| Red run by mutation, reverted: WEB-65 (a loading page above the layouts), WEB-69 (one build identity) | FAIL: 200 instead of 307 and 404; the tab keeps the old document |
| Red run of the page check with its old filter                                                         | FAIL, 5 of 6: every broken page reads as clean                   |
| Red run of the corrections: the click on text, DS-51 (2), its story, ADW-27 (2)                       | FAIL, as each statement names                                    |
| Red run by mutation, reverted: the late failure without the area's error page                         | FAIL: the header is gone                                         |
| `apps/web` unit tests, types, lint, dependency rules                                                  | PASS (283 tests)                                                 |
| Built server                                                                                          | PASS (50 cases)                                                  |
| End-to-end cases                                                                                      | PASS (59 cases)                                                  |
| Units of the design system (124) and admin (156); the design system's stories and screenshots         | PASS                                                             |
| `pnpm check:structure`, `pnpm docs:check`                                                             | PASS                                                             |
| A person's pass with a screen reader                                                                  | NOT RUN                                                          |
