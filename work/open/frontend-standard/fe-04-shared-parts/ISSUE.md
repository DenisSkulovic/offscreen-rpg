# FE-04 | The design system offers the parts every web package writes by hand

**Type:** Feature
**State:** In verification
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-04-shared-parts`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

A web package can build a page, its title, links, loading, a failed read, a local time, and a pending or wrapping button from `@offscreen/design-system`, without a class string or a repair of its own. A pressed button keeps keyboard focus, and a date rendered on the server survives hydration.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [DS-43 to DS-50, and DS-19, DS-25, DS-42](../../../../packages/web/design-system/REQUIREMENTS.md#required-behavior).
- **Open questions:** the 44 px minimum on touch screens is an [owner decision](../EPIC.md#owner-decisions). Here it is only a size a caller chooses; no existing control changes.

## Scope

- **In scope:** `Button` (`pending`, the sizes `touch` and `choice`), `ButtonLink`, `TextLink`, `Page`, `PageHeader`, `ReadFailure`, `Loading`, `LocalTime`, their stories and screenshots.
- **Out of scope:** using the parts (FE-06, FE-08 to FE-13); linked form fields (FE-15).
- **Investigated source:** the design system, the hand-written versions in the web packages and `apps/web/app`, and Base UI's installed source for a focusable disabled button and for `render`.
- **Removed or replaced:** the statement that a pending Button is not required; `PaginationLink`'s own anchor, which is now a `ButtonLink`. The hand-written versions stay until their package is converted in FE-06 and FE-08 to FE-13.

## Specification impact

| Specification | Disposition | Evidence or decision                                                               |
| ------------- | ----------- | ---------------------------------------------------------------------------------- |
| Product       | Unchanged   | No screen changes                                                                  |
| System        | Unchanged   | No guarantee between units changes                                                 |
| Component     | Changed     | `packages/web/design-system/REQUIREMENTS.md`: statements above, exports, file list |
| Related pages | Changed     | The package README; the `status` sentence of the web interface rule                |

## Plan

Requirement, failing test, code; then one round of corrections after the independent review, in the same order.

## Verification plan

- **Acceptance criteria:** a pending button pressed again by pointer and keyboard keeps focus and sends once; a date printed in UTC hydrates in another zone without an error, also where the browser cannot name its zone.
- **Checks and verification points:** the package's unit, browser and story tests, types and lint, `pnpm check:structure`, `pnpm docs:check`.
- **Not assigned here:** journeys through real screens, which come with each conversion.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | not estimated  | not estimated    | 293          | 24             |
| Stories       | not estimated  | not estimated    | 204          | 4              |
| Tests         | not estimated  | not estimated    | 513          | 0              |
| Documentation | not estimated  | not estimated    | 34           | 11             |

Documentation excludes this record and the epic. 30 screenshots are new and 2 changed.

## Progress

Built. The independent review accepted it without a High finding, and its five corrections are made. Next: landing on `main`.

## Verification record

| Check                                                                                          | Result                                                                                                          |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Red run on the unchanged code: DS-19, DS-30, DS-42 to DS-50                                    | FAIL, as each statement names; six specs, and the committed browser file, because their component did not exist |
| Red run of the corrections: DS-25, DS-43, DS-44, DS-47, DS-50                                  | FAIL, 4 unit and 9 browser cases                                                                                |
| Unit tests                                                                                     | PASS (117)                                                                                                      |
| Browser tests                                                                                  | PASS (27)                                                                                                       |
| Every story, light and dark, with the accessibility check, in the pinned image                 | PASS (162); this run writes the screenshots, and a separate comparison run is NOT RUN here                      |
| Types, lint, `pnpm check:structure`, `pnpm docs:check`                                         | PASS                                                                                                            |
| Tests of the packages that use the design system                                               | NOT RUN                                                                                                         |
| `Page` and `Loading` rendered in a real Server Component; a person's pass with a screen reader | NOT RUN; only the absence of a client directive is checked. They come with the first conversion                 |
