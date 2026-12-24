# FE-07 | Each route sends measurably less JavaScript, and a budget keeps it so

**Type:** Improvement
**State:** In progress
Measured and planned; construction has not started.
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-07-less-javascript`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

Every route of the web application loads at least a quarter less JavaScript than at `f17c352cdd`, Zod reaches the browser once, and a check refuses a route that grows past its limit.

## Requirements

- **Kind of change:** maintenance for the size itself (no behavior changes), and a requirements change for the budget: a new statement in the [web requirements](../../../../apps/web/REQUIREMENTS.md).
- **Requirements built to:** the "less JavaScript first" sentence of the [web interface rule](../../../../.agents/rules/web-interface.md); every existing statement of the touched packages stays valid.
- **Open questions:** none for the owner. The limits below are a proposal for the reviewer.

## Scope

- **In scope:** the `package.json` of the ten web packages, the module format of the eleven CommonJS server packages, the loading of the document viewer, the budget and its requirement.
- **Out of scope:** Zod's own size, the size of Next and React, styles, images, and the quality controls.
- **Investigated source:** the bundles of `apps/web`, the exports and compiler configuration of every package, and the consumers of `./schemas`, at `f17c352cdd`.
- **Removed or replaced:** the CommonJS builds; the Drizzle type conversions of `admin` and `authn`.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                       |
| ------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No screen changes                                                                                                          |
| System        | Unchanged   | No guarantee between units changes                                                                                         |
| Component     | To change   | `apps/web/REQUIREMENTS.md`: the budget and its limits; `admin` and `authn`: the type conversion goes from their file lists |
| Related pages | To change   | READMEs of `admin`, `text-versioning` and the design system                                                                |

## Measurements

First-load JavaScript per route in kB gzip (1 kB = 1000 bytes, level 9), summed over the chunks that Next 16.5.3 names in `.next/diagnostics/route-bundle-stats.json`. Base `f17c352cdd`. The builds with a change had `E2E_COVERAGE=1` for source maps, which adds 0.3 to 0.9 kB. Columns A and B are each alone; the later columns add up.

| Route                                   | Before | A: ES modules | B: design system `sideEffects` | A + B | A + B + C: other web packages | A + B + C + D: viewer on demand |
| --------------------------------------- | -----: | ------------: | -----------------------------: | ----: | ----------------------------: | ------------------------------: |
| `/_not-found`                           |    306 |           306 |                            163 |   163 |                           163 |                             163 |
| `/`                                     |    364 |           366 |                            221 |   222 |                           163 |                             163 |
| `/sign-in`                              |    364 |           366 |                            221 |   222 |                           180 |                             180 |
| `/account`                              |    365 |           366 |                            222 |   223 |                           192 |                             192 |
| `/account/billing`                      |    469 |           374 |                            326 |   231 |                           218 |                             218 |
| `/home`                                 |    494 |           387 |                            381 |   281 |                           226 |                             226 |
| `/stories`                              |    490 |           387 |                            380 |   276 |                           223 |                             223 |
| `/stories/new`                          |    489 |           386 |                            379 |   275 |                           260 |                             260 |
| `/stories/starts/[clientKey]`           |    497 |           394 |                            387 |   283 |                           230 |                             230 |
| `/stories/[storyId]`                    |    497 |           394 |                            388 |   284 |                           232 |                             232 |
| `/stories/[storyId]/history`            |    486 |           383 |                            344 |   240 |                           222 |                             222 |
| `/stories/[storyId]/history/[sequence]` |    486 |           383 |                            344 |   240 |                           224 |                             224 |
| `/stories/[storyId]/archive`            |    526 |           423 |                            434 |   330 |                           317 |                             278 |
| `/control`                              |    379 |           381 |                            275 |   276 |                           252 |                             252 |
| `/control/[userId]`                     |    379 |           381 |                            275 |   276 |                           261 |                             261 |

What the source maps show:

- Nine routes carry two copies of Zod. The second, 96 kB, is Zod's CommonJS build with every translation, loaded by the CommonJS `./schemas` entries of `billing`, `document-collections`, `stories`, `story-play` and `storyteller`. The ES module build holds English only, so the translations need no measure of their own.
- Every route, the not-found page included, carries the whole design system with 283 kB (minified) of Base UI and 89 kB of the resizable panels, which only the workbench uses. `loading.tsx` and `error.tsx` import from the root barrel, and without `sideEffects` the bundler must keep all of it.
- The same happens to the barrels of the web packages: `/stories/[storyId]` carries the New story form with its dialogs.
- What stays is 163 kB, mostly React and Next.

## Plan

In order of gain for risk. Each step is its own commit.

1. **B and C.** `"sideEffects": false` in the `package.json` of the ten packages under `packages/web/`. A search found no module of theirs that acts when loaded; the design system's stylesheet is imported by the application, not by a component. The import form does not change, and `optimizePackageImports` is not needed.
2. **A.** The server packages that are still CommonJS become ES modules: `db`, `text-versioning`, `usage`, `entitlements`, `pricing`, `billing`, `model-execution`, `document-collections`, `stories`, `story-play` and `storyteller` get `"type": "module"`. `apps/api`, `apps/worker` and the other packages are ES modules already.
   - The five browser-facing packages alone do not compile (911 errors): TypeScript then loads Drizzle's declarations twice, once for `@offscreen/db` as CommonJS and once for the package. All eleven together do.
   - In source: 65 relative imports in 25 files of `db` get their `.js` ending, and four uses of `__dirname` or `__filename` become `import.meta`. In tests: the imports of `db`'s integration tests, and the BIL-28 case, which looks for `require("zod")` in the built file.
   - Then `src/db/drizzle.mapper.ts` of `admin` and `authn` loses its reason: remove the type conversion there, with the sentences about it in their requirements and READMEs.
3. **D.** `packages/web/library/src/components/open-document.tsx` loads the document viewer with `next/dynamic`. The 39 kB are saved only while no document is open; with one open they still load. Do it only if a browser shows that an opened document is in the server's HTML and nothing jumps.
4. **The budget**, below, with limits taken from the build after steps 1 to 3.

**Not done.** `next/dynamic` for the pickers of New story: their triggers are on the page from the first paint, so the window's code would load at once anyway, and loading it at the press would delay the window and its focus. The workbench is not in a production build. Two entries for one package (ES module and CommonJS side by side) would load the same schema or class twice, and is not needed.

## Budget proposal

- **Check:** one unit test, `apps/web/test/public/page-weight.test.ts`, reads the build's `route-bundle-stats.json`, compresses each named chunk with `node:zlib` and compares the sum with the limit of the route. No dependency, no network, no clock.
- **Where it runs:** in `test:unit` of `apps/web`. That task already depends on `build`, so the pre-push hook and CI have the numbers and pay only for the compression. No quality control changes: `turbo.json`, the hook, the workflows and the root scripts stay as they are. A separate script or task would change them, and need a tooling issue.
- **Limits**, in kB gzip, about 5 to 8 percent above the measured size:

| Routes                                                       | Largest measured | Limit |
| ------------------------------------------------------------ | ---------------: | ----: |
| `/`, `/_not-found`                                           |              163 |   175 |
| `/sign-in`, `/account`                                       |              192 |   205 |
| `/account/billing`, `/home`, `/stories`, and a story's pages |              232 |   245 |
| `/stories/new`, `/control`, `/control/[userId]`              |              261 |   275 |
| `/stories/[storyId]/archive` (335 if step 3 is not done)     |              278 |   295 |

- A route without a limit fails, and so does a limit without a route.
- **When it fails:** the message names the route, its size, its limit and its largest chunks. The person looks for a new dependency, a heavy part on the first paint or a second copy of a library, with `next analyze`. If the growth is worth it, they raise the limit in the same change and say why in the commit; the reviewer judges it.
- **What it does not see:** code loaded later, styles and images.

## Risks

| Risk                                         | Finding                                                                                                                                                                                             |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The same class loaded twice, `instanceof`    | Goes down: one format, so one copy of each package. A dependency that itself calls `require` on Drizzle or Zod could still load a second copy; the API's `instanceof z.ZodType` fixture is the test |
| Type resolution                              | All 23 server units build. Type checking of 15 units and what they need fails only in `db`'s integration test, on endings                                                                           |
| Tests                                        | Unit tests with A: `storyteller`, `db`, `document-collections`, `story-play` pass; `billing` fails only in BIL-28                                                                                   |
| Temporal workflows                           | The workflow bundle builds from the ES module. Replay of a running workflow was not tried                                                                                                           |
| Source maps                                  | Unchanged: `tsc` writes them as before, and the browser's exist only with `E2E_COVERAGE=1`                                                                                                          |
| Production image, commands run as files      | Every public entry the API and the Worker depend on loads in Node 24. The images, the migration command and the reconcile command were not run                                                      |
| A later module with a side effect is dropped | `sideEffects: false` removes a bare import of such a module without a word. The package README says so                                                                                              |

## Verification plan

- **Acceptance criteria:** the table above is met by an ordinary build; a route over its limit, a route without a limit and a limit without a route are each refused.
- **Checks and verification points:** unit tests, types and lint of the changed units; the integration tests of `db`, `story-play`, `api` and `worker` once, since their module format changes; the web server's integration tests and the journeys; `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`.
- **Not assigned here:** loading time on a real phone.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 110            | 100              | 0            | 0              |
| Tests         | 110            | 40               | 0            | 0              |
| Documentation | 30             | 15               | 0            | 0              |

Documentation excludes this record.

## Progress

Measured on 2026-12-25 with six builds; every trial is reverted. Next: step 1.

## Verification record

Trials only, in this worktree at `f17c352cdd`, nothing built to stay. The library and stories unit tests passed with A to D. In the design system one case (DS-31, select) failed in the full run and passed when run alone; the cause is not established. NOT RUN: every integration and browser test, lint, the images.
