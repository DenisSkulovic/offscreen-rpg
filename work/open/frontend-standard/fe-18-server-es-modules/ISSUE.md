# FE-18 | The server packages that the browser reads are ES modules, so Zod ships once

**Type:** Improvement
**State:** In progress
Planned from a trial; selected on 2026-12-25.
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-18-server-es-modules`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

No route carries more than one copy of Zod, every server package is an ES module, and the limits of WEB-71 are lowered to the new sizes.

## Requirements

- **Kind of change:** maintenance. No statement changes except the limits of WEB-71, and the sentences about the type conversion below.
- **Requirements built to:** [WEB-71](../../../../apps/web/REQUIREMENTS.md#bounds), and the unchanged sets of the eleven packages.
- **Open questions:** none known.

## Scope

- **In scope:** `db`, `text-versioning`, `usage`, `entitlements`, `pricing`, `billing`, `model-execution`, `document-collections`, `stories`, `story-play`, `storyteller`; then the type conversion in `admin` and `authn`; then the limits.
- **Out of scope:** `apps/api`, `apps/worker` and the other packages, which are ES modules already; `apps/web`, which names no format.
- **Removed or replaced:** the CommonJS builds, and the conversion of Drizzle's types in `src/db/drizzle.mapper.ts` of `admin` and `authn`, whose stated reason is that `@offscreen/db` is CommonJS.

## Findings

`billing`, `document-collections`, `stories`, `story-play` and `storyteller` publish `./schemas` as CommonJS. Zod's CommonJS build comes with them, about 96 kB gzip with every translation, beside the ES module build that the web packages import. The latter holds English only, so the translations need no work of their own.

A trial on 2026-12-25 at `f17c352cdd`, together with FE-07's `sideEffects`, in kB gzip:

| Route                                   | Now | With ES modules |
| --------------------------------------- | --: | --------------: |
| `/_not-found`                           | 162 |             163 |
| `/`                                     | 162 |             163 |
| `/sign-in`                              | 179 |             180 |
| `/account`                              | 191 |             192 |
| `/account/billing`                      | 313 |             218 |
| `/home`                                 | 329 |             226 |
| `/stories`                              | 326 |             223 |
| `/stories/new`                          | 362 |             260 |
| `/stories/starts/[clientKey]`           | 334 |             230 |
| `/stories/[storyId]`                    | 335 |             232 |
| `/stories/[storyId]/history`            | 325 |             222 |
| `/stories/[storyId]/history/[sequence]` | 327 |             224 |
| `/stories/[storyId]/archive`            | 420 |             317 |
| `/control`                              | 250 |             252 |
| `/control/[userId]`                     | 259 |             261 |

## Plan

1. `"type": "module"` in the eleven manifests, all at once. The five browser-facing ones alone fail with 911 type errors: TypeScript then loads Drizzle's declarations twice, once through `@offscreen/db` as CommonJS and once for the package.
2. Source: the 65 relative imports of `db` that lack it get their `.js` ending (`/index.js` for a folder), in 25 files. `import.meta.dirname` replaces `__dirname` in `match-worker.client.ts` (`document-collections`), `src/worker/index.ts` (`story-play`) and `migrate.entry.ts` (`db`); `import.meta.url` replaces `pathToFileURL(__filename)` in `test-database.module.ts` (`db`).
3. Tests: the same endings in the integration tests of `db`; the BIL-28 case, which looks for `require("zod")` in the built file. Other tests still name `__dirname` or `__filename`, which Vitest provides.
4. Remove the type conversion in `admin` and `authn`, with the sentences about it in their requirement sets and READMEs. Not tried.
5. Lower the limits of WEB-71 to 5 to 8 percent above the new sizes.

## Risks

| Risk                               | What the trial showed                                                                                                                                                        | Still to run                                                               |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| A class loaded twice, `instanceof` | One format, so one copy of each package                                                                                                                                      | The API's suite, whose fixture compares with `z.ZodType`                   |
| Types                              | All 23 server units build; the type check fails only in `db`'s integration test, on endings                                                                                  | Lint                                                                       |
| Behavior                           | Every public entry the API and the Worker use loads in Node 24. Unit tests of `storyteller`, `db`, `document-collections` and `story-play` pass; `billing` fails only BIL-28 | Unit tests of the other six; every integration suite; the end-to-end suite |
| Durable workflows                  | The workflow bundle builds                                                                                                                                                   | Replay of a workflow started by the old build                              |
| Commands run as files              | Nothing                                                                                                                                                                      | The migration command and the reconcile command, from `dist`               |
| Production images                  | Nothing                                                                                                                                                                      | Build and start the API and Worker images                                  |

## Verification plan

- **Acceptance criteria:** each route is within the lowered limits, and no first chunk holds Zod's CommonJS build.
- **Checks and verification points:** everything in the last column above, and `pnpm check:structure`.
