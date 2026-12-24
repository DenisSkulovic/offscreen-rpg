# FE-07 | Each route sends measurably less JavaScript, and a budget keeps it so

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-07-less-javascript`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

Every route loads at least a fifth less JavaScript first than at `240ad566c1`, and a check refuses a route that grows past its limit.

## Requirements

- **Kind of change:** requirements change (the limit, and what the design system's manifest declares).
- **Requirements built to:** WEB-71 in the [web requirements](../../../../apps/web/REQUIREMENTS.md#bounds) and DS-38 in the [design system's](../../../../packages/web/design-system/REQUIREMENTS.md).
- **Open questions:** whether the limit should also hold a push back. That needs a change of `turbo.json`, a quality control (see [Verification plan](#verification-plan)).

## Scope

- **In scope:** the `sideEffects` declaration of the ten packages under `packages/web/`, the limit of each route and its test.
- **Out of scope:** the second copy of Zod ([FE-18](../fe-18-server-es-modules/ISSUE.md)); the size of Next, React and Zod; styles and images.
- **Investigated source:** the bundles of `apps/web` through their source maps, and all 227 modules of the web packages.
- **Removed or replaced:** nothing.

## Specification impact

| Specification | Disposition | Evidence or decision               |
| ------------- | ----------- | ---------------------------------- |
| Product       | Unchanged   | No screen changes                  |
| System        | Unchanged   | No guarantee between units changes |
| Component     | Changed     | WEB-71 and its policy line; DS-38  |
| Related pages | Changed     | The README of `apps/web`           |

## Measurements

First-load JavaScript in kB gzip (1 kB = 1000 bytes), summed over the chunks Next 16.5.3 names for each route in `.next/diagnostics/route-bundle-stats.json`.

| Route                                   | Before | Now | Limit |
| --------------------------------------- | -----: | --: | ----: |
| `/_not-found`                           |    306 | 162 |   172 |
| `/`                                     |    364 | 162 |   172 |
| `/sign-in`                              |    364 | 179 |   190 |
| `/account`                              |    365 | 191 |   203 |
| `/account/billing`                      |    469 | 313 |   332 |
| `/home`                                 |    494 | 329 |   349 |
| `/stories`                              |    490 | 326 |   346 |
| `/stories/new`                          |    489 | 362 |   384 |
| `/stories/starts/[clientKey]`           |    497 | 334 |   354 |
| `/stories/[storyId]`                    |    497 | 335 |   355 |
| `/stories/[storyId]/history`            |    486 | 325 |   345 |
| `/stories/[storyId]/history/[sequence]` |    486 | 327 |   347 |
| `/stories/[storyId]/archive`            |    526 | 420 |   446 |
| `/control`                              |    379 | 250 |   266 |
| `/control/[userId]`                     |    379 | 259 |   275 |

- **Cause.** Without `sideEffects` the bundler keeps every module of a package whose barrel a page imports. The not-found page carried the whole design system, with 283 kB (minified) of Base UI and 89 kB of resizable panels, and every story page the New story form.
- **That the declaration is true** was checked by reading the syntax tree of the 227 modules: at the top level they hold only imports, exports, types, functions and constants. The calls among the constants make a value the module exports or uses (`z.object`, `cva`, `cn`, `createContext`, `createAuthClient`, `catchError`); none configures a library, registers something or adds a polyfill. The only bare imports are of `server-only`, whose own manifest governs it. The style sheets of the design system stay declared, and the built style sheet of the application is the same file before and after.
- **What stays** is about 160 kB, mostly React and Next, and a second copy of Zod on nine routes.

**Tried and left out**

- The document viewer loaded on demand (`next/dynamic`): 39 kB less on the archive while no document is open. In a browser the placeholder led straight to the text and the link kept the focus, with a slow chunk too. After one failed chunk, however, every other document also said "This version cannot be shown" until the page was loaded again, though the network was back. [LW-24](../../../../packages/web/library/REQUIREMENTS.md) requires the other versions to stay usable.
- The pickers of New story on demand, not built: their triggers show at the first paint, so their code would load at once anyway.

## Plan

Requirement, failing test, manifest lines, in three commits.

## Verification plan

- **Acceptance criteria:** the table is met by an ordinary build; a route over its limit, a route without a limit, a limit without a route, and a build that Turborepo did not just make are each refused.
- **Checks and verification points:** `apps/web/test/server/page-weight.integration.ts`, in the built-server suite. It is not a unit test, as first planned: `turbo.json` runs the unit tests of `apps/web` without building it, and such a test passed on an old build. The integration task builds first and is never cached. CI runs it after each landing; the push does not.
- **Not assigned here:** loading time on a real phone (WEB-56).

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 12             | 0                | 12           | 0              |
| Tests         | 80             | 0                | 83           | 0              |
| Documentation | 5              | 2                | 4            | 3              |

Documentation excludes this record, FE-18's and the epic.

## Progress

Built and reviewed by the coordinator, who did not write it: accepted, no finding.

## Verification record

2026-12-25, in the linked worktree:

- Red on the unchanged code: WEB-71 with all 15 routes over their limits, DS-38 without the declaration.
- PASS: the integration suite of `apps/web` (52 built-server cases, 11 others), the end-to-end suite (59), the design system's browser, story and picture tests in the pinned image (207), unit tests, types, lint and `lint:deps` of `apps/web` and the design system.
- The DS-31 select case, which failed once in a full run while measuring, passed in every run since. Its output was not kept and the cause is not established.
- NOT RUN: a page on a real phone.
