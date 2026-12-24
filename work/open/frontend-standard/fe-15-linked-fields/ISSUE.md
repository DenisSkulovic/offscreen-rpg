# FE-15 | A field links its own label, help and error

**Type:** Feature
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-15-linked-fields`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

A feature writes a field once, without an identifier, and assistive technology is told its name, its help, its error and whether it is invalid. Before, every caller wired this by hand, and the allowance form left its help and error unlinked.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [DS-33, DS-19, DS-27, DS-42 and the file list](../../../../packages/web/design-system/REQUIREMENTS.md#required-behavior). The packages that use fields keep their requirements unchanged.
- **Open questions:** none.

## Scope

- **In scope:** `Field` on Base UI's Field, `FieldItem` for an option of a Radio Group, `Textarea` as part of a field, and every caller in admin, library, stories and story workbench.
- **Out of scope:** the rest of each package's conversion (FE-08 to FE-13); a form library.
- **Investigated source:** Base UI 1.9.0's Field, label and validation source, and every use of the field parts.
- **Removed or replaced:** `Label` (now `FieldLabel`), `FieldSet`, `FieldLegend`, `FieldGroup`, `FieldSeparator`, `FieldContent`, the error list of `FieldError` and the responsive layout, which no package used; the native `select` of the workbench, now the design system's Select.

## Specification impact

| Specification | Disposition | Evidence or decision                                                      |
| ------------- | ----------- | ------------------------------------------------------------------------- |
| Product       | Unchanged   | No journey changes                                                        |
| System        | Unchanged   | No guarantee between units changes                                        |
| Component     | Changed     | `packages/web/design-system/REQUIREMENTS.md`: statements above, file list |
| Related pages | Changed     | The design system's README                                                |

## Plan

Requirement, failing test, code.

## Verification plan

- **Acceptance criteria:** each kind of control is found by its label, described by help and error, activated by its label, and refused without moving the focus; the caller alone decides what is invalid.
- **Checks and verification points:** unit tests, types and lint of the five packages; the design system's browser and story tests; `pnpm check:structure`, `pnpm docs:check`.
- **Not assigned here:** a person's pass with a screen reader.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | not estimated  | not estimated    | 179          | 277            |
| Stories       | not estimated  | not estimated    | 152          | 181            |
| Tests         | not estimated  | not estimated    | 462          | 180            |
| Documentation | not estimated  | not estimated    | 48           | 50             |

Documentation excludes this record and the epic. Four screenshots are new, four are deleted and 34 changed.

## Progress

Done. The independent review found one High finding, a Field that refused `ref`, `id` and other native attributes (DS-34); it is corrected.

## Verification record

| Check                                                                                               | Result                                                                                                     |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Red run on the unchanged code: DS-33, DS-27, DS-42, ADW-12 to ADW-14, STW-11, STW-46, STW-48, SWB-6 | FAIL, 26 unit cases (17, 3, 4 and 2 by package); the browser file did not load without `FieldItem`         |
| Unit tests: design system, admin, library, stories, story workbench                                 | PASS (124, 154, 102, 188, 130)                                                                             |
| Browser tests and every story, light and dark, with the accessibility check                         | PASS (197); one earlier run on an empty Vite cache FAILED 26 stories, two repeats on an empty cache passed |
| Screenshots in the pinned image                                                                     | Updated and looked at beside the old ones; rewritten after the rebase without a difference                 |
| Types and lint of the five packages, `pnpm check:structure`, `pnpm docs:check`                      | PASS                                                                                                       |
| End-to-end journeys; a person's pass with a screen reader                                           | NOT RUN                                                                                                    |
| Independent review                                                                                  | 0 Critical, 1 High, 0 Medium, 2 Low; corrected                                                             |
