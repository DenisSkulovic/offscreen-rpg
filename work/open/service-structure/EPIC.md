# Service structure | every server-side package can be opened and owned by a person

**State:** In progress
**Selected by:** owner, 2026-12-23

## Outcome

Every server-side package and the Worker's own logic follow the [service structure rule](../../../.agents/rules/service-structure.md): named services with injected dependencies, one kind per file. Behavior, contracts, stored data and guarantees stay as they are. An engineer who opens a package cold can say what it does from its file names and retell an operation from one public method.

The owner is the test of that. Passing checks do not show it.

## Kind of change

Maintenance against the baseline: the requirements of each package stay valid and their specification tests are the judge. Tests move from calling loose functions to calling services; no assertion is lost.

## Issues, in order

| Issue                        | Outcome                                                                                                                                                                                                                                                                                                                                                                                                | Depends on |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| SERVICES-01                  | Done: the rule is binding and nothing contradicts it                                                                                                                                                                                                                                                                                                                                                   | none       |
| SERVICES-02                  | Done, on `main`: Story Play's start, choose, retry, write and publish are services                                                                                                                                                                                                                                                                                                                     | 01         |
| Owner reads SERVICES-02 cold | Open, on `main`, and not a gate since the owner ordered the whole conversion on 2026-12-23. A correction to the shape is applied to every converted package                                                                                                                                                                                                                                            | 02         |
| SERVICES-05                  | Done: Usage                                                                                                                                                                                                                                                                                                                                                                                            | 02         |
| SERVICES-06                  | Done: Document Collections                                                                                                                                                                                                                                                                                                                                                                             | 02         |
| SERVICES-08                  | Done: Agents                                                                                                                                                                                                                                                                                                                                                                                           | 02         |
| SERVICES-09                  | Done: Models                                                                                                                                                                                                                                                                                                                                                                                           | 02         |
| SERVICES-10                  | Done: Model Execution                                                                                                                                                                                                                                                                                                                                                                                  | 05, 09     |
| SERVICES-11                  | Done: Storyteller                                                                                                                                                                                                                                                                                                                                                                                      | 02         |
| SERVICES-12                  | Done: Stories and Content Packages                                                                                                                                                                                                                                                                                                                                                                     | 06, 11     |
| SERVICES-13                  | Done: Admin                                                                                                                                                                                                                                                                                                                                                                                            | 05         |
| SERVICES-14                  | Done: Billing, Entitlements and Pricing                                                                                                                                                                                                                                                                                                                                                                | 02         |
| SERVICES-15                  | Done: Images                                                                                                                                                                                                                                                                                                                                                                                           | 10         |
| SERVICES-16                  | Done: Authn 2 services, Text Versioning 2, Database 1; Cache, Object Storage, Observability and Temporal Payloads have none and are clients, rules and codecs                                                                                                                                                                                                                                          | 06         |
| SERVICES-04                  | Done, on `main`: the rest of Story Play to the 20 services and the folder tree the owner approved on 2026-12-23, below                                                                                                                                                                                                                                                                                 | 05 to 12   |
| SERVICES-17                  | Done, on `main`: the Worker to the 3 services the owner approved on 2026-12-23: `WorkerHost`, `TaskQueue`, `UnitObservation`. Building the models stays in the Worker                                                                                                                                                                                                                                  | 04         |
| SERVICES-03                  | Rule 9 of `pnpm check:trace` refuses a file without a kind and each kind's plain violations, in every server-side unit, with no list of exceptions; the 105 findings it began with are fixed. Approved by the owner on 2026-12-23                                                                                                                                                                      | all others |
| SERVICES-18                  | Done, on `main`: Usage rebuilt to its approved list of seven services; the service list and the file list are binding rules and `check:trace` enforces both                                                                                                                                                                                                                                            | 05         |
| SERVICES-19                  | Done, on `main`: a service file may have 500 lines; every other limit stays                                                                                                                                                                                                                                                                                                                            | 01         |
| SERVICES-20                  | Done, on `main`: Usage's folders after the owner's questions: `public/` for the entries, `transaction/` for `finance/`, the database's time in `db/`                                                                                                                                                                                                                                                   | 18         |
| SERVICES-21                  | Agents, Models, Storyteller and Document Collections again, to the short service lists the owner approved on 2026-12-23: 3, 2, 6 and 9 services. Done: all four                                                                                                                                                                                                                                        | 18         |
| SERVICES-22                  | Done, on `main`: Usage's unit tests sit beside their files as `*.spec.ts`; the rule and its check. Other packages follow after the owner has judged Usage                                                                                                                                                                                                                                              | 20         |
| SERVICES-23                  | Done, on `main`: the frontend's and the API's files and where their tests sit; Admin Web as the frontend example; Knip knows spec files; Usage's shared input checks in `input/`                                                                                                                                                                                                                       | 22         |
| SERVICES-24                  | Done, on `main`: the other nine packages of `packages/web/` to the same file and test rules, one landing each                                                                                                                                                                                                                                                                                          | 23         |
| SERVICES-25                  | Done, on `main`: a service's constructor may have six parameters, every other function four; the `*.server.ts` kind                                                                                                                                                                                                                                                                                    | 01         |
| SERVICES-26                  | Done, on `main`: Document Collections, Usage and Model Execution in nested folders, to the trees the owner approved on 2026-12-23; only folders moved                                                                                                                                                                                                                                                  | 04         |
| SERVICES-27                  | Done, on `main`: `apps/web` to the same file and test rules; the Storyhand link's lost size and style, found by its review, is back                                                                                                                                                                                                                                                                    | 24         |
| SERVICES-28                  | Done, on `main`: repositories only touch tables: the nine that received another package's service give it back to their services, with behavior unchanged                                                                                                                                                                                                                                              | 17         |
| SERVICES-29                  | Done, on `main`: `apps/api`: the four services, the folder tree and the `*.middleware.ts` kind the owner approved on 2026-12-23, with Nest's own parts for everything that answers a request; behavior unchanged                                                                                                                                                                                       | 28         |
| SERVICES-30                  | Done, on `main`: Tooling: `eslint.config.mjs` lets `apps/api/src/host/process-end.client.ts` end the process instead of the file it replaces, `bootstrap/process-lifecycle.ts`. Approved by the owner on 2026-12-23; the rule allows as many files as before                                                                                                                                           | 29         |
| SERVICES-31                  | Done, on `main`: `apps/api`: every file with logic has its own spec beside it; requests through the assembled application are integration tests                                                                                                                                                                                                                                                        | 29         |
| SERVICES-32                  | Done, on `main`: `tools/storyteller-publish`: its requirement set, the two services and two folders the owner approved on 2026-12-23; commands and output unchanged                                                                                                                                                                                                                                    | 29         |
| SERVICES-33                  | Done, on `main`: `tools/db-migrations`: one table list instead of twelve files, the snapshot comparison is a rules file, and the text store preflight of migration 0027 is deleted; approved by the owner on 2026-12-23                                                                                                                                                                                | 29         |
| SERVICES-34                  | `apps/api`: telemetry is flushed after everything has closed; a refused `PREVIEW_SUBSCRIBER_REDIS_URL` stops startup                                                                                                                                                                                                                                                                                   | 31         |
| SERVICES-35                  | Tooling: `knip.json` leaves the spec files of `apps/api` out of production code. Approved by the owner on 2026-12-23                                                                                                                                                                                                                                                                                   | 31         |
| SERVICES-36                  | `cache`, `object-storage`, `temporal-payloads`, `text-versioning`, `entitlements`, `pricing`, `db`: every file with logic has its own spec beside it; an object larger than its claim-check reference now fails decoding for good                                                                                                                                                                      | 22         |
| SERVICES-37                  | `billing`, `observability`, `authn`, `images`, `models`: every file with logic has its own spec beside it. Fixed on the way: Billing refuses another account's invoice, reads every page of subscriptions and shows the one that ended last; a stream part that cannot be measured stops the step's source. Tooling: the two `schemas-pure` rules skip test files, approved by the owner on 2026-12-23 | 22         |

**The owner read converted Usage on 2026-12-23 and rejected its shape:** 20 services and 84 files, most of them fragments. Conversion without a [service list](../../../.agents/rules/service-structure.md#the-service-list) produced it. No further package lands until the owner has approved its services and folders and its set specifies every file ([file list](../../../.agents/rules/service-structure.md#the-file-list)); packages already on `main` (Agents, Models, Storyteller, Document Collections, Story Play's converted part) get a list and are rebuilt to it where they differ.

One package is converted at a time where they share files or callers; independent ones may run in parallel. A package lands whole, so no package keeps two structures for long.

## Control change selected by the owner

On 2026-12-23 the owner approved, for SERVICES-18, one change of a [quality control](../../../.agents/rules/code-quality.md#structure-gate): in `.dependency-cruiser.cjs` the rule `usage-administration-importers` names the entry's new built path, `packages/commerce/usage/dist/src/administration/index.js`. Who may import it does not change. Nothing else in a control changes. Witness: an import from Story Play is refused by that rule, Admin's passes.

On 2026-12-23 the owner approved, for SERVICES-19, a second change: in `eslint.quality.config.mjs` `max-lines` is 500 for `*.service.ts` files. It stays 300 for every other file, and the limits on constructor parameters, function length and complexity stay as they are. At 300 the limit moved logic out of the service that owns it. Witness: a service file of 301 lines passes and one of 501 is refused; a rules file of 301 is refused.

On 2026-12-23 the owner approved, for SERVICES-20, a third change: in `.dependency-cruiser.cjs` the rules `usage-composition-importers` and `usage-administration-importers` name the entries' new built paths, `packages/commerce/usage/dist/src/public/composition.index.js` and `administration.index.js`. Who may import them does not change. The same approval adds the file name `src/public/<entry>.index.ts` for re-exporting entries with no folder of their own; a folder whose only file re-exports is not allowed.

On 2026-12-23 the owner approved, for SERVICES-23, a fourth change: in `knip.json`, `*.spec.ts` and `*.spec.tsx` files of `packages/` are not production files, so Knip stops reporting them as unused. Nothing else it reports changes.

On 2026-12-23 the owner approved, for SERVICES-25, a fifth change: in `eslint.quality.config.mjs` the constructor of a class in a `*.service.ts` file may have six parameters. Every other function keeps four, in service files too. Story Play showed the need: designed strictly to four it became 27 services, some without a job of their own; with six, 20. Before that, the limit had shown that nobody owned an attempt, so four stays what a design aims for.

On 2026-12-23 the owner approved, for SERVICES-03, four changes: `check:trace` gains the blocking rule 9; in `eslint.config.mjs` only `CallBudgetService` and `ImageJobService` of Model Execution may call Usage's `settlement.settleAttempt`, where the rule before named an import that no longer exists; `knip.json` no longer names the missing `src/migrations/cli.ts`; and in `.dependency-cruiser.cjs` the rule `no-import-app-api-integration` names the API's settings entry by its new file, `env.rules.js`.

## Story Play's services and folders (SERVICES-04)

The owner approved this tree on 2026-12-23, after a first list of 16 whose constructors needed up to nine dependencies. The `## Services` and `## Files` sections of [Story Play's requirement set](../../../packages/domain/story-play/REQUIREMENTS.md) specify it before any code; when construction finds that a service or folder must change, the owner decides first.

```text
src/
  story/                  StoryAccess
  spending/               Spending
  attempts/               Attempt: an admitted attempt's whole life
  library/                Library: reads of the story's documents
  tools/                  no service: the shape, refusals and paging every Storyteller tool shares
  steps/                  StoryCommand: start, choose, retry
    admission/            StepAdmission
  writing/                WritePassage
    briefing/             Briefing: what the Storyteller is told
    turn/                 StorytellerTurn
      model-step/         ModelStep
      tool-calls/         ToolCall: runs and records each tool call
      workspace/          Workspace: the Storyteller's files
    publication/          Publication
    recovery/             Recovery
  erasure/                StoryErasure
  reading/                StoryReading
  watching/
    progress/             Progress
    inspection/           Inspection
  illustrations/          Illustration, IllustrationAnswer
  db/  schemas/  worker/  public/
```

The specification and the code reach `main` together: `check:trace` refuses a set whose tables do not match the source, so half a conversion cannot land.

## The Worker's services and folders (SERVICES-17)

Approved by the owner on 2026-12-23; built after Story Play.

```text
apps/worker/src/
  config/                 the settings and their refusals
  host/                   WorkerHost: start, health, signals, exit
    queue/                TaskQueue
      observation/        UnitObservation
  roles/                  what the Story Play role is built from
```

## Recorded for later issues

- **Flat folders elsewhere.** SERVICES-26 regroups Document Collections, Usage and Model Execution. The owner approved these trees on 2026-12-23; each folder holds the service it had. Document Collections: `collections/` with `adoption/`; `writing/` with `editions/` and `managed/`; `reading/` with `editions/`, `members/`, `search/`, `grep/` and `masks/`; beside them `texts/`, `versions/`, `operations/`, `db/`, `schemas/` and `adapters/`. Usage: `allowance/` with `accounts/`, `limits/` and `meters/`; `spending/` with `operations/`, `attempts/` and `settlement/`; beside them `reports/`, `transaction/`, `money/`, `input/`, `db/`, `public/` and `testing/`. Model Execution: `calls/` with `record/` and `budget/`; `reconciliation/`; `images/` with `submission/`, `completion/` and `storage/`; beside them `db/`, `money/` and `telemetry/`.

- **`apps/api`, end of the process.** The 30 s grace period holds exactly the pre-stop delay (5 s), the drain (20 s) and the telemetry flush (5 s): no margin when all three run to their limit. A pool that fails to close is only logged by Nest, and the process exits zero; no requirement asks for more.
- **`apps/api`, requirements against code.** API-40 describes an event id the developer stream never sets. `GET stories/starts/:clientKey` has no parameter schema (API-14). `OFFSCREEN_DEPLOYMENT` counts as a story setting, so alone it refuses startup. `SharedRateLimitStorage` itself never runs against a real Redis; the Redis chart's test runs its commands. API-41 calls the status table closed but no requirement lists its codes. The spending and illustration routes are missing from `ROUTES`, so their telemetry names no route.
- **Temporal payloads, two loose inputs.** The namespace `.` or `..` meets TP-16, but object storage refuses the key it makes, so the first large payload fails instead of startup. A claim-check reference with extra fields is accepted, while TP-10 allows only digest and size.
- **Design system, requirements not met yet.** Its [known gaps](../../../packages/web/design-system/README.md#known-gaps) list focus, hover, target size, names and function `className`. Each fix starts with its failing test and changes screenshots.
- **`apps/web`, protected controls.** `eslint.config.mjs` still names `apps/web/src/test/**`, which no longer exists; the two entries can go.
- **SERVICES-28, repositories that call a service.** Seven repositories of Story Play and `ModelCallRepository` receive the text store, and Admin's `AccessRepository` receives AuthN's user directory. The rule stays as it is and the code changes (owner, 2026-12-23): the services call those packages directly. No `StoryTextService` is added, because it would only forward. `StoryAccessService` makes every read from Stories, so that no Story Play service exceeds six dependencies. SERVICES-03 then needs no exception for repositories.
- **List check, known limit.** A file that imports its own package by name (`@offscreen/usage/db`) passes the folder check; `docs/system/engineering-environment.md` states neither that nor that `Error` subclasses in a service file need no row.
- **Usage, small leads.** `correctHeld` in `src/testing/fake-settlement.service.ts` reads better as a private method. Routes are ordered by `<` in `operations/operation.schema.ts` and by `localeCompare` in `reports/usage-report.rules.ts`. The product decisions left open are in the package README's known gaps.
- **SERVICES-18, not run.** `infra/development/local-admin.e2e.mjs` and the browser suite, which need running applications; four calls or paths in them were renamed.
- **Billing, `reconcile` command.** Its exit statuses (BIL-25) have no test.
- **Small leads.** AuthN's GitHub scope repeats `user:email`. The branch `coefficient < 0n` in Models' `usd-decimal.rules.ts` cannot be reached.

## Acceptance

- Each converted package: its unit, integration and affected browser suites pass, its uncovered lines and branches do not grow, and a reader who did not write it can retell its main operations.
- The static check of SERVICES-03 passes on every server-side package with no exception.
- The owner opens packages of their choice and can follow them.
