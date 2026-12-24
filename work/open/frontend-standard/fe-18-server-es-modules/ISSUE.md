# FE-18 | The server packages that the browser reads are ES modules, so Zod ships once

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-18-server-es-modules`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

No route carries more than one copy of Zod, every server package is an ES module, and the limits of WEB-71 are lowered to the new sizes.

## Requirements

- **Kind of change:** maintenance, with one sentence added to WEB-71: a route's first JavaScript holds at most one copy of Zod. TV-16 no longer promises that the entries of `text-versioning` load through `require()`: nothing requires them.
- **Requirements built to:** [WEB-71](../../../../apps/web/REQUIREMENTS.md#bounds), and the unchanged sets of the eleven packages.
- **Open questions:** none known.

## Scope

- **In scope:** `db`, `text-versioning`, `usage`, `entitlements`, `pricing`, `billing`, `model-execution`, `document-collections`, `stories`, `story-play`, `storyteller`; then the type conversion in `admin` and `authn`; then the limits.
- **Out of scope:** `apps/api`, `apps/worker` and the other packages, which are ES modules already; `apps/web`, which names no format.
- **Removed or replaced:** the CommonJS builds; the conversion of Drizzle's types in `admin` and `authn`, with `db/drizzle.mapper.ts` of `authn` and the type `AuthDatabase`, which no one else named; the setting that pointed Storyteller's tests at Drizzle's CommonJS copy; the filter for the names Node adds to a CommonJS module, in the tests that had it; the two `require()` tests of `text-versioning`.

## Findings

`billing`, `document-collections`, `stories`, `story-play` and `storyteller` publish `./schemas` as CommonJS. Zod's CommonJS build comes with them, about 96 kB gzip with every translation, beside the ES module build that the web packages import. The latter holds English only, so the translations need no work of their own.

Measured on 2026-12-25, in kB gzip. "Before" is `4c5c875775`; "Now" includes FE-17.

| Route                                   | Before |   Now | Limit |
| --------------------------------------- | -----: | ----: | ----: |
| `/_not-found`, `/`                      |    162 | 162.7 |   172 |
| `/sign-in`                              |    179 | 179.6 |   190 |
| `/account`                              |    191 | 191.7 |   203 |
| `/account/billing`                      |  313.7 | 218.3 |   232 |
| `/home`                                 |  329.2 | 226.3 |   240 |
| `/stories`                              |  326.7 | 223.3 |   237 |
| `/stories/new`                          |  362.9 | 260.3 |   276 |
| `/stories/starts/[clientKey]`           |  334.3 | 230.8 |   244 |
| `/stories/[storyId]`                    |  335.4 | 232.0 |   246 |
| `/stories/[storyId]/history`            |  325.4 | 222.4 |   236 |
| `/stories/[storyId]/history/[sequence]` |  327.4 | 224.5 |   238 |
| `/stories/[storyId]/archive`            |  420.8 | 317.6 |   337 |
| `/control`                              |    250 | 251.7 |   266 |
| `/control/[userId]`                     |    259 | 260.8 |   275 |

**Found while building**

- Playwright compiles what a test requires to CommonJS, where `import.meta` is an error, so the end-to-end setup stopped. The harness now imports the server packages.
- `pg` is now loaded by an import. It is still patched, with the telemetry's import hook and without it; Pino is patched only with the hook. The database metrics suite now loads `pg` as the db package does.
- That hook wraps every ES module, and there are more of them, so a process starts slower and holds more memory. Measured by the reviewer on the Worker, whose limit is 1024 MiB:

  | Worker                        | Before                     | Now                         |
  | ----------------------------- | -------------------------- | --------------------------- |
  | Modules loaded, with the hook | 1.5 s, 380 to 400 MB       | 2.3 to 2.7 s, 483 to 516 MB |
  | Modules loaded, without it    | about 1.1 s, 325 to 348 MB | the same                    |
  | Ready                         | 526 to 532 MB              | 634 to 657 MB               |

  The API's modules take about 0.3 s more. [TEL-01](../../telemetry-import-hook/ISSUE.md) is proposed to wrap only what is instrumented.

## Specification impact

| Specification | Disposition                                                    | Evidence or decision                                     |
| ------------- | -------------------------------------------------------------- | -------------------------------------------------------- |
| Product       | Unchanged                                                      | No page looks or behaves differently                     |
| System        | Unchanged                                                      | No guarantee between units changes                       |
| Component     | Changed: WEB-71; TV-16; the file lists of `admin` and `authn`  | The conversion's reason was the format of the db package |
| Related pages | Changed: the README of `admin`, which explained the conversion | The same                                                 |

## Plan

1. `"type": "module"` in the eleven manifests, all at once: the five browser-facing ones alone make TypeScript load Drizzle's declarations twice.
2. The missing `.js` endings in `db`, and `import.meta` for `__dirname` and `__filename`, in source and tests.
3. The type conversion of `admin` and `authn`. `authn` names the type of `@offscreen/db`, which moves from its development to its production dependencies.
4. The limits of WEB-71, first, as the failing test.

## Risks

| Risk                               | Result                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A class loaded twice, `instanceof` | PASS. One format, so one copy of each; the API's suite, which compares with `z.ZodType`, passes                                                                                                                                                                                                                                                |
| Types and lint                     | PASS                                                                                                                                                                                                                                                                                                                                           |
| Behavior                           | PASS. All unit suites, the integration suites of the server packages, the API, the Worker and the repository's root, and the end-to-end suite. One Worker case (WRK-22) failed once; see below                                                                                                                                                 |
| Durable workflows                  | PASS. The durable suites; and six histories of the three Workflows, one cut off while its Activity ran, recorded from the old build with stand-in Activities, replay on the new one. A history with a changed Activity name is refused. The replay test is proposed as [HEALTH-20](../../repository-health/health-20-workflow-replay/ISSUE.md) |
| Commands run as files              | PASS. The migration command applied the last migration to a disposable database, and the reconcile command ended with an empty report, both in the API image                                                                                                                                                                                   |
| Production image of the API        | PASS. Built from its Dockerfile, started without the story routes, answered both health routes and ended with code 0                                                                                                                                                                                                                           |
| Production image of the Worker     | NOT RUN: none exists. PASS for its entry file from a pruned production install: ready beside a Temporal server and a database, and ended with code 0                                                                                                                                                                                           |
| A prebuilt workflow bundle         | NOT RUN: nothing builds one yet                                                                                                                                                                                                                                                                                                                |

## Verification plan

- **Acceptance criteria:** each route is within the lowered limits, and no route's first chunks hold two copies of Zod.
- **Checks and verification points:** the table above, and `pnpm check:structure`.

## Footprint

| Lines         | Actual added | Actual removed |
| ------------- | ------------ | -------------- |
| Product code  | 152          | 156            |
| Tests         | 164          | 285            |
| Documentation | 5            | 8              |

Documentation excludes `work/`. No estimate was made.

## Progress

Built. The independent review of `805d8a7806` accepted it on 2026-12-25 without a Critical or High finding; its smaller findings are corrected or are the proposed issues named here.

## Verification record

2026-12-25, in the linked worktree:

- Red on the unchanged build: the nine routes over the new limits, and two copies of Zod on the same nine.
- The server suites and the image ran before the rebase onto FE-17, which changed no server file. The suites of `apps/web` (64), the end-to-end suite (60), types, lint, unit tests and the structure gate ran after it.
- WRK-22 failed once, while the API's suite ran beside it: the Worker did not answer its readiness route within 20 s. It passed in the nine runs since, one of them beside the API's suite. The cause is not established: [HEALTH-19](../../repository-health/health-19-process-test-failures/ISSUE.md).
- The case of `apps/web` that ends an end-to-end run with SIGHUP failed in two of three runs on the old server build, before any change to the code, and passed in the last run. It has the same issue.
- `schema:generate` of `authn` still runs offline. It leaves out the unique index `account_provider_identity_unique`, which the committed table file holds; the script as it was before this issue does the same. The committed file is unchanged.
- After the rebase onto `e6d02e32c4` and the review's corrections: unit tests, types and lint under the new rules of the touched packages, the page weight case on a fresh build, the structure gate and `pnpm docs:check`, all PASS.
- NOT RUN: a cluster, a real Temporal service, a paid model call.
