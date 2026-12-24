# FE-03 | Lint and formatting enforce what they can judge of the web rules

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-03-web-lint`
**Selected by:** owner, 2026-12-24, with the epic, as its tooling issue

## Outcome

A web change that breaks one of the mechanically checkable [web rules](../../../../.agents/rules/stack-web.md#enforcement) is refused by the ordinary lint, in every web package and not only in the host.

## Requirements

- **Kind of change:** maintenance of the checks, and one requirements change: a class of Tailwind's own palette has no style ([DS-1](../../../../packages/web/design-system/REQUIREMENTS.md)).
- **Requirements built to:** DS-1; strict checking and no hidden debt in the [engineering environment](../../../../docs/system/engineering-environment.md).
- **Open questions:** none.

## Scope

- **In scope:** `eslint.config.mjs`, `.prettierrc.json`, the lint inputs in `turbo.json`, four new pinned development dependencies, Next's lint plugin at the version of Next, the theme's palette reset, and the code those rules rewrite.
- **Out of scope:** rules the code does not yet meet. They come on in FE-14, after the conversions.
- **Removed or replaced:** the hand-written cleanup in eleven specs of `apps/web`, now in its one test setup.

## Specification impact

| Specification | Disposition | Evidence or decision                                            |
| ------------- | ----------- | --------------------------------------------------------------- |
| Product       | Unchanged   | No behavior changes                                             |
| System        | Unchanged   | The strict-checking statement already asks for this             |
| Component     | Changed     | DS-1: no color utility exists beyond the roles                  |
| Related pages | Changed     | [Stack web](../../../../.agents/rules/stack-web.md#enforcement) |

## Plan

Refused cases first, then the rules, then the automatic rewrites, each read for a lost assertion.

## Verification plan

- **Acceptance criteria:** each new refusal has a refused case; semantic classes and the document viewer's own renderer are accepted; no allowance is added.
- **Checks and verification points:** lint, typecheck and unit tests of every web package; `lint-rules` and `check-structure` integration tests; the design system's screenshots; `pnpm check:structure` with the control change declared.
- **Not assigned here:** rules that wait for the conversions (FE-14).

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 250            | 100              | 253          | 91             |
| Tests         | 200            | 100              | 384          | 191            |
| Documentation | 100            | 5                | 76           | 3              |

Product code includes the lint configuration and the rewritten class names.

## Progress

Done. The independent review found one High finding, class names in constants, merge calls and styles files that lint did not read. It is corrected and confirmed. The reviewed revision of the controls is `8bd0e13ac2`.

## Verification record

| Check                                                                 | Result                                                         |
| --------------------------------------------------------------------- | -------------------------------------------------------------- |
| Lint, typecheck and unit tests of `apps/web` and the ten web packages | PASS                                                           |
| `lint-rules` integration cases                                        | PASS (33)                                                      |
| Design system screenshots in the pinned browser image, light and dark | PASS (162), no picture changed                                 |
| Independent review of the control change, and its confirmation        | 0 Critical, 1 High, 3 Medium, 4 Low; accepted after correction |
