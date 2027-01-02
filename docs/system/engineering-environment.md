# Engineering environment

**Type:** system requirements. **Owns:** what the repository's engineering system and local development environments guarantee to the people and agents who build Storyhand: reproducible builds, correct tasks, quality admission, truthful verification and independent local environments. **Does not own:** the architecture principles and the laws on where code lives ([solution strategy](../architecture/solution-strategy.md#principles), [architecture boundaries](../../.agents/rules/architecture-boundaries.md)), how code is written and the structure gate's thresholds ([code quality](../../.agents/rules/code-quality.md)), what proof a change needs ([verification](../../.agents/rules/verification.md)), branches and joins ([Git lifecycle](../../.agents/rules/git-lifecycle.md)), credentials and supply-chain integrity ([security boundaries](security-boundaries.md)), or the selected tools ([engineering tour](../../ENGINEERING.md#selected-monorepo-engineering-direction)).

## Purpose

Let a small team and its coding agents change any part of the workspace concurrently, with every result built reproducibly, checked by the agreed quality controls that cannot weaken themselves, and readable by an engineer new to the code; and let each developer run the whole system locally without sharing anything with another.

## Required behavior

### Engineering system

- **Human-ownable.** Configuration, scripts, the task graph and CI pass the same [readability standard](../../.agents/rules/code-quality.md#the-tired-engineer-test) as product code, using conventional tools in their conventional shape, so an engineer can find a check, run it and understand its failure without project-specific knowledge.
- **No unnecessary machinery.** A repository script exists only where no native feature or maintained dependency can do the job, and states why. No second tool duplicates a selected tool's job.
- **Declared, reproducible dependencies.** Each unit declares every package it imports. Third-party versions are exact, one lockfile resolves the whole workspace, and CI and release installs use it unchanged. A release's pruned install resolves the same dependencies as the full workspace. Toolchain versions are pinned, and an unsupported toolchain is refused.
- **Reproducible builds.** A build is reproducible from the pinned toolchain and the lockfile. Qualification uses outputs built from the stated revision, and a clean build is always available.
- **Tasks run correctly.** Each root command runs every task after the tasks whose outputs it consumes. A direct unit command is supported when its prerequisites are documented. No command reports a result from output that is stale for the revision it claims. Incremental development stays available.
- **Strict checking.** Every unit compiles under the shared strict type-checking baseline, and the settings [TypeScript](../../.agents/stacks/typescript/typescript.md#compiler-safety) names as correctness boundaries are never weakened. All TypeScript, browser and server, production and test, is linted with type information under the strictest presets its maintained linters publish (for typescript-eslint, its strict and stylistic type-checked sets), and each framework's code under that framework's recommended rule sets (React, accessibility, Next.js, TanStack Query, Node). A preset rule is turned off, relaxed or left out because the linter cannot run it only with its reason written beside it in the configuration.
- **Every script is TypeScript.** Repository scripts, tools, hooks and tests are TypeScript that Node starts directly, compiled by nobody, under the same strict compiler and lint rules as product code. JavaScript stays only where a tool asks for it by name (the structure gate's ESLint, the dependency-cruiser and the PostCSS configurations), in the Kubernetes installers that INFRA-REQ-01 replaces, and in records of work; `pnpm docs:check` refuses any other file.
- **Conventions are enforced by tools.** Every binding (B) or project-default (D) convention that a maintained tool can decide is enforced, blocking, by that tool: naming of files and identifiers, export and import style, forbidden constructs, import cycles, undeclared dependencies and formatting among them. Review holds only what no tool can decide. Advisory (A) patterns do not become rules ([convention tiers](../../.agents/rules/code-quality.md#convention-tiers)).
- **One way to do each recurring thing.** Every workspace has the same manifest shape: an ES module package with declared `exports`, the same task names with the same meaning (`build`, `typecheck`, `lint`, and the three test commands `test:unit`, `test:integration` and `test:e2e`), one test runner, and a compiler configuration that extends the shared one. A check refuses a workspace that departs from that shape. Shared configuration (compiler, lint, test) lives once and is extended, never copied.
- **Every file is checked.** Each check covers every file of its kind in the repository: production source, tests, tools, scripts, configuration and infrastructure code. Only generated output, vendored code and throwaway prototypes are excluded, and each exclusion is written in the check's configuration.
- **Architecture laws are enforced.** The [architecture laws](../../.agents/rules/architecture-boundaries.md) are checked mechanically and blocking. Each law has one enforcing tool and is written once per package family or path convention, not as a list of per-package exceptions; a package narrows what it offers through its declared `exports`. The limits that review owns instead are stated with the laws.
- **No hidden debt.** No check carries a record of tolerated violations, and every existing violation is reported by the ordinary command until it is fixed. A rule is introduced at full strength even when the code does not yet meet it. An inline exception names its rule and its reason, covers the smallest site, and is reported when it no longer suppresses anything. It cannot disable a correctness-boundary check (`any`, a non-null assertion, an unsafe typed operation, a `@ts-` suppression, a deprecated API, or an unsupported Node builtin): those findings are fixed in the code or decided in the linter configuration. The structure limits, cognitive complexity and duplicated code apply to tools, scripts and infrastructure code as to application source; their existing violations are reported by the gate and a candidate may not add one. A candidate never adds a violation, so work that reduces existing violations stays admissible while others remain. An unused-code finding is a lead, never permission to delete.
- **Quality admission by the target.** A candidate is admitted by its target's own quality controls, which the candidate cannot change. What CI runs, and when, is in [What CI runs](#what-ci-runs). One failing check never hides independent results.
- **Only the owner lands on `main`.** A change reaches `main` only through a pull request on GitHub that the owner merges by hand. GitHub refuses every direct push, force-push and deletion of `main`, from administrators too. An agent opens the pull request and never merges it, enables auto-merge or changes the protection. (inspection: `gh api repos/{owner}/{repo}/branches/main/protection`)
- **A person can follow what lands.** Every pull request to `main` is one change of one kind, small enough for the owner to understand by scrolling through it, and leaves `main` working. Its description says what changed where, what to read first, what could break and what was not verified. Work that is larger lands as a planned sequence of such pull requests. The [pull request rule](../../.agents/rules/pull-requests.md) owns the kinds, the limits and the form. (inspection)
- **`main` stays green.** A revision is **green** when CI passed on its pull request. The push of a branch runs a few quick checks first and is refused when any fails, or when it pushes a commit other than the checked-out one or from a checkout with uncommitted changes. What they are, and in which order, is in [the list of steps](#what-runs-locally). CI then runs on the pull request, as merged with `main`: everything that decides whether it may land is verified there: the static checks, the structure gate, the documentation, every unit test, coverage against the numbers of `main`, and the integration and end-to-end tests that the change can reach. A pull request is ready for the owner only when its CI is green, and pull requests that wait together only when CI is also green on [all of them merged together](../../.agents/rules/git-lifecycle.md#several-open-pull-requests). CI runs again on `main` after the merge; a red run there is an [emergency](../../.agents/rules/git-lifecycle.md#when-main-is-red): it is repaired or reverted before anything else lands, and [an issue says so](#what-ci-runs).
- **Requirements and tests trace each other.** `pnpm check:trace` reads every requirement set and every test title and reports, per unit: a statement that is not `(not built)` and has neither a test whose title names its ID nor an `(inspection)`, `(analysis)` or `(demonstration)` method; a test title that names an ID that does not exist; a `(not built)` statement with no expected-failure test (`it.fails` or `it.todo`) naming it, and an expected-failure test whose statement is not marked; a workspace or infrastructure unit with no set, or whose README does not link its set in its first lines. A test that names no ID is reported as a lead, never as an error. Link resolution of the sets belongs to the documentation link check. A test citing a missing ID or a duplicated ID blocks. The other findings that exist on `main` are reported until fixed, and a candidate that adds one is refused.
- **Every component requirement set has the one format.** For every `REQUIREMENTS.md`, `pnpm check:trace` refuses each departure from the [requirement-set format](../../.agents/rules/requirement-sets.md) it can judge:
  - a title other than the unit's path, an opening without its four entries, or an unknown kind of unit;
  - a heading that is missing, added or out of order, a section that is neither filled nor `None: <reason>.`, and a filled section that also says `None:`;
  - a Concerns table without exactly its rows, or a row with neither a statement ID nor `None: <reason>.`;
  - an ID cited in Interface, Owned data or Concerns that the set does not declare;
  - table declarations in the unit's source while Owned data says `None:`;
  - a statement of more than 60 words, two sentences of a statement on one line, a table cell of more than 200 characters, each counted without link targets;
  - a date, an approval, a pinned commit or a note about a test run in the text.

  A departure that exists on `main` is reported until fixed, and a candidate that adds one is refused.
- **Every requirement says what it is for.** A component requirement set opens with the few promises its unit makes, and every statement names the promise that would break without it ([promises and reasons](../../.agents/rules/requirement-sets.md#promises)). For every `REQUIREMENTS.md`, `pnpm check:trace` refuses, as departures from the format:
  - a set without a Promises section, or with more than 12 promises;
  - a promise without a name, without a `For:` line that links what it serves outside the set, numbered twice or with another prefix than the set's, or that no statement keeps, and an entry among the promises that is none;
  - a statement that does not end with the promise it keeps, or that names more than two, one that the set does not make, or promises in more than one place;
  - a statement marked `(no reason found)` that the Open questions do not list, or that also names a promise.

  A set without a Promises section is reported as that one departure. Whether a named reason is true is for the [review](../../.agents/rules/requirement-sets.md#review).
- **The service list and the code name the same services.** For every requirement set with a `## Services` section, `pnpm check:trace` refuses a class in a service file (`*.service.ts` in the unit's `src/`, except under `src/testing/`) that no row names, however it is exported, a row whose service has no file, a second row for one service, a statement ID in a row that the set does not declare, an ID range that runs backwards, and a statement ID in more than one row. A row marked `(not built)` needs no file, and is refused once its service exists.
- **The folder list and the code agree.** For every requirement set with a `## Folders` section, `pnpm check:trace` refuses a TypeScript or JavaScript file in the unit's `src/` that lies in no folder the section describes (test files, whose names end in `.test`, `.spec` or `.integration`, excepted), a row that names anything but a folder, a row with an empty cell, a folder in two rows, an import from a folder of the unit that the importing file's folder is not allowed to import from, a source file importing a test file, an allowed import of a folder no row describes, and folders that may import each other in a circle, where imports of the wiring in `./` do not count. A package or app whose set lacks this section, or that has a service class file and lacks `## Services`, is reported by name; a change that removes either section, or adds a package or a first service file without it, is refused.
- **Every server-side file is one kind and keeps to it.** In the source of every package outside `packages/web/`, of `apps/api`, `apps/worker` and every tool, `pnpm check:trace` refuses a TypeScript or JavaScript file whose suffix is no [kind of file](../../.agents/stacks/typescript/file-kinds.md#the-kinds-of-file). Only `index.ts` and the process entries `main.ts` and `cli.ts` have none; `apps/api` also has Nest's own kinds (controller, guard, filter, pipe, providers), its `app.ts`, and its further entries `*-main.ts` and `start-*.ts`. It refuses a service, repository, client, server, codec, tool or state file that declares no class or declares a function beside it, a function in a schema or types file, a repository that imports a service, and a rules or mapper file that imports a service, repository or client, types included. Imports are judged by the imported file's name inside the unit; a service of another package received by a repository is for the reviewer. There is no list of exceptions.
- **Every file with logic has its unit spec beside it.** In a package or app with a `*.spec.*` file in its `src/`, `pnpm check:trace` refuses a service, rules, mapper, schema, state or tool file (outside `src/testing/`) without a spec of the same name beside it, and in `packages/web/*` and `apps/*` except the Worker any file in `src/` without one that [testing](../../.agents/rules/testing.md#where-a-test-file-sits) does not exempt; a story of the same name serves for a file of the design system. It also refuses a spec without the file it is named after or that does not import a value from it, and any other `*.spec.*` or `*.test.*` file outside `test/public/` and `e2e/`; one of Next's own files in `apps/web` may have a spec beside it. The `test:unit` script of a unit with such specs runs them, `.ts` and `.tsx`, in every folder that holds one (`test-kinds.check.ts`). A package or app that has such files and no spec in `src/` is named as a lead, never refused, until its tests are moved.
- **Controls are protected.** The configurations and commands that decide admission change only through an authorized tooling issue bound to its reviewed revision, and every control that materially determines admission refuses an unauthorized change mechanically. The limits left to review are stated in [code quality](../../.agents/rules/code-quality.md#structure-gate). This protects the tools from silent change; it is not a supply-chain guarantee.
- **New units are covered automatically.** Every applicable check covers a new unit through path conventions and native workspace discovery, without a tooling change or a registry entry.
- **Enforcement changes carry proof.** A change to an enforcement mechanism shows a case that passes and a case that is refused. A durable automated witness is kept only where a material guarantee needs repeated proof.
- **Concurrent construction.** Every check and task runs correctly from any checkout against a named target revision and never reads or changes another checkout's state; shared content-addressed stores are allowed. Integration into a target happens one candidate at a time.
- **Discoverable commands.** Every check a contributor is expected to run has a root command with a plain name and one stable meaning, runs the same way locally and in CI, and states its prerequisites.

### What CI runs

- **Always the checks that need no services.** Every pull request and every push runs formatting, the structure gate, the documentation checks, the static checks (build, types, lint, dependency rules) and the unit tests. For the static checks and unit tests the task cache replays each result whose inputs did not change.
- **Only the tests a change can reach.** On a pull request, an integration or end-to-end suite starts only when one of its [inputs](#invariants) differs from `main`. A job without a suite to run does not start.
- **The decision holds up nobody.** The job that decides which suites start installs only the dependencies of the unit it runs, because every suite waits for it.
- **Everything, when it cannot be told.** Every suite runs on a push to `main`, when a pull request changes what decides this (`.github/workflows/`, `.github/actions/`, `turbo.json`, [`tools/ci-scope`](../../tools/ci-scope/REQUIREMENTS.md)), and when the comparison with `main` fails.
- **A suite may be shared out over jobs.** The infrastructure tests are, by folder: each of them runs in exactly one of the parts.
- **Several changes add up.** A pull request starts the suites that any of its files reaches. Taking in the newest `main` adds none.
- **One answer for a pull request.** The job `Everything needed has passed` waits for all other jobs of its workflow, and fails unless each of them succeeded or had nothing to do. GitHub can therefore require it, `docs` and `structure` before a merge, whichever jobs a change starts.
- **A red `main` is told.** When the run after a push to `main` fails, or one of its jobs is stopped, an issue of the type `Bug` with the label `platform` names the run, the commit and those jobs. A run that a newer push replaced before it began is no failure. While that issue is open, a further red run of the same workflow becomes a comment on it. For each failed job it says when the pull request had not run that job, because then either an [input](#invariants) is missing or the test fails by chance; the log tells which. A run of a pull request, also one from a fork, never opens an issue.
- **A new advisory is told.** Once a day, and when started by hand, `pnpm audit --prod` asks for advisories against the production dependencies in the lockfile of the workspace. For those without a [recorded reason](../../pnpm-workspace.yaml), an issue of the type `Bug` with the label `platform` names the package, the severity, the advisory and the fixed version, if one is named. While that issue is open, only an advisory that it does not name yet, or a further package under a named one, becomes a comment on it. A clean audit writes nothing. An audit that could not run, or whose answer is not understood, fails the run and never counts as clean. The report stops no push and no merge. The release's content bootstrap has a lockfile of its own, which this report does not read.
- **A new unit is safe by default.** Its suite counts the database migrations and the test services as inputs until its own `turbo.json` says that it uses none.

This table is exact, and every file of the repository has its row: the last one that names it. `its own` is the suite of the unit that the file is in. `as its unit` is what the row of that unit says. `application` is the browser tests of the whole application, `local Admin` the test of its launcher.

[ci-scope.check.ts](../../scripts/repo-tools/ci-scope.check.ts) compares the table with what Turbo reports for each file. It fails when a file starts another set of suites than its row says, when a row or one of its patterns names no file, and when a row or a name in it is mistyped. So neither a new unit, a new dependency nor a changed input can make CI run more or less than is written here.

| A change of | Files | Integration tests | Other suites |
| --- | --- | --- | --- |
| Whatever no later row names | `**` | none | none |
| Account Erasure | `packages/domain/account-erasure/**` | account-erasure, worker | application, infrastructure |
| Admin | `packages/domain/admin/**` | admin, api, db-migrations, web | application, infrastructure, local Admin |
| Agents | `packages/ai/agents/**` | account-erasure, agents, api, db-migrations, illustrations, model-execution, stories, story-play, story-starters, storyteller, storyteller-evaluation, storyteller-publish, web, worker | application, infrastructure, local Admin |
| Authentication | `packages/platform/authn/**` | account-erasure, admin, api, authn, db-migrations, story-play, storyteller-evaluation, web, worker | application, infrastructure, local Admin |
| Billing, Pricing | `packages/commerce/{billing,pricing}/**` | api, billing, db-migrations, web, worker | application, infrastructure, local Admin |
| Cache | `packages/foundation/cache/**` | account-erasure, api, cache, db-migrations, illustrations, stories, story-play, story-starters, storyteller, storyteller-evaluation, storyteller-publish, web, worker | application, infrastructure, local Admin |
| Database | `packages/foundation/db/**` | all but cache, config, design-system, object-storage, observability, temporal-payloads | application, infrastructure, local Admin |
| Document Collections | `packages/platform/document-collections/**` | account-erasure, api, db-migrations, document-collections, illustrations, stories, story-play, story-starters, storyteller-evaluation, web, worker | application, infrastructure, local Admin |
| Entitlements | `packages/commerce/entitlements/**` | none | none |
| Illustrations | `packages/domain/illustrations/**` | account-erasure, api, db-migrations, illustrations, story-play, storyteller-evaluation, web, worker | application, infrastructure, local Admin |
| Image Jobs, Images | `packages/ai/{image-jobs,images}/**` | account-erasure, api, db-migrations, illustrations, image-jobs, story-play, storyteller-evaluation, web, worker | application, infrastructure, local Admin |
| Library, Story Play | `packages/domain/{library,story-play}/**` | account-erasure, api, db-migrations, story-play, storyteller-evaluation, web, worker | application, infrastructure, local Admin |
| Model Execution | `packages/ai/model-execution/**` | account-erasure, api, db-migrations, model-execution, story-play, storyteller-evaluation, web, worker | application, infrastructure, local Admin |
| Models | `packages/ai/models/**` | account-erasure, api, db-migrations, model-execution, story-play, storyteller-evaluation, web, worker | application, infrastructure, local Admin |
| Object Storage | `packages/foundation/object-storage/**` | account-erasure, api, db-migrations, illustrations, image-jobs, object-storage, story-play, storyteller-evaluation, temporal-payloads, web, worker | application, infrastructure, local Admin |
| Observability | `packages/foundation/observability/**` | account-erasure, admin, api, authn, billing, db-migrations, model-execution, observability, story-play, storyteller-evaluation, web, worker | application, infrastructure, local Admin |
| Stories | `packages/domain/stories/**` | account-erasure, api, db-migrations, illustrations, stories, story-play, story-starters, storyteller-evaluation, web, worker | application, infrastructure, local Admin |
| Story Starters | `packages/domain/story-starters/**` | api, story-starters | application, infrastructure, local Admin |
| Storyteller | `packages/domain/storyteller/**` | account-erasure, api, db-migrations, illustrations, stories, story-play, story-starters, storyteller, storyteller-evaluation, storyteller-publish, web, worker | application, infrastructure, local Admin |
| Temporal Payloads | `packages/foundation/temporal-payloads/**` | account-erasure, api, db-migrations, story-play, storyteller-evaluation, temporal-payloads, web, worker | application, infrastructure, local Admin |
| Text Versioning | `packages/foundation/text-versioning/**` | account-erasure, agents, api, db-migrations, document-collections, illustrations, model-execution, stories, story-play, story-starters, storyteller, storyteller-evaluation, storyteller-publish, text-versioning, web, worker | application, infrastructure, local Admin |
| Usage | `packages/commerce/usage/**` | account-erasure, admin, api, db-migrations, illustrations, image-jobs, model-execution, story-play, storyteller-evaluation, usage, web, worker | application, infrastructure, local Admin |
| The screens | `packages/web/**` | web | application, local Admin |
| The design system and what draws documents with it | `packages/web/{design-system,document-viewer}/**` | design-system, web | application, local Admin |
| The API | `apps/api/**` | api | application, infrastructure, local Admin |
| The Web application | `apps/web/**` | web | application, local Admin |
| The Worker | `apps/worker/**` | worker | application, infrastructure |
| The migration tool | `tools/db-migrations/**` | db-migrations | infrastructure, local Admin |
| A repository tool, hook or lint rule | `scripts/**`, `.agents/test/**`, `.agents/tools/*.ts`, `.cursor/{hooks/**,hooks.json}`, `.githooks/**`, `*.{json,mjs,cjs}`, `.c8rc.json`, `.dependency-cruiser.cjs`, `.gitignore`, `oxlint*.config.ts` | none | repository tools |
| An editor or formatter setting | `.prettierrc.json`, `.remarkrc.json` | none | none |
| The shared build and test setup | `packages/foundation/config/**`, `patches/**`, `.npmrc`, `.node-version`, `.gitattributes`, `turbo.json`, `tsconfig*.json`, `pnpm-workspace.yaml` | all | all |
| What the root installs and runs | `package.json`, `pnpm-lock.yaml`, `vitest.config.ts` | none | infrastructure, local Admin, repository tools |
| Kubernetes and other infrastructure | `infra/**` | none | infrastructure |
| The broker's queues | `infra/kubernetes/platform/rabbitmq/chart/definitions/topology.json` | api, billing, worker | application, infrastructure |
| Local development | `infra/development/**`, `scripts/dev*.sh`, `compose*.yaml`, `.env.example`, `.dockerignore` | none | infrastructure, local Admin |
| The broker of development and tests | `infra/development/{rabbitmq.conf,rabbitmq-test-users.json}` | api, billing, observability, worker | application, infrastructure, local Admin |
| An infrastructure test of local development | `infra/development/**/*.integration.ts` | none | infrastructure |
| The models that tests and development imitate, and the operator of test accounts | `infra/development/{package.json,turbo.json,scripted-model.ts,scripted-looks.json,usage-administration.ts,usage-operator.ts}` | web | application, infrastructure, local Admin |
| The route of the imitated models | `infra/development/scripted-route.json` | none | application, infrastructure, local Admin |
| The rules of allowance rights | `infra/development/admin-allowance-grants.sql` | admin, api | application, infrastructure, local Admin |
| The shape of telemetry | `infra/platform/observability/dev/collector.yaml` | model-execution, story-play | infrastructure |
| The test of the local Admin launcher | `infra/development/local-admin.e2e.ts` | none | local Admin |
| The databases that tests start | `scripts/test-services.sh` | all but config, design-system, story-starters, storyteller-publish | application, infrastructure, repository tools |
| The publishing tool of storytellers | `tools/storyteller-publish/**` | storyteller-publish | none |
| The evaluation tool of the Storyteller | `tools/storyteller-evaluation/**` | storyteller-evaluation | none |
| The settings of a unit | `{apps,packages/*,tools}/*/{package.json,turbo.json,tsconfig*.json,.gitignore,postcss.config.mjs,LICENSE*}` | as its unit | as its unit, repository tools |
| The integration tests of a unit | `{apps,packages/*,tools}/*/{test/**,vitest.config.ts}` | its own | none |
| The types that a unit's tests are checked with | `packages/*/*/tsconfig.test.json` | its own | repository tools |
| A public type test, a static check | `packages/*/*/test/public/**`, `scripts/**/*.check.ts` | none | none |
| A unit test | `**/*.{spec,test}.{ts,tsx}` | none | none |
| CI itself | `.github/{workflows,actions}/**`, `tools/ci-scope/{package.json,src/**}` | all | all |
| A unit test of what decides this | `tools/ci-scope/src/*.spec.ts` | none | none |
| A browser test | `apps/web/{e2e/**,playwright.config.ts}` | none | application |
| The support of the browser tests | `apps/web/e2e/{fixtures,screens,support}/**`, `apps/web/e2e/*.ts` | web | application |
| A test of that support | `apps/web/e2e/support/*.{integration,test}.ts` | web | none |
| A story of a component | `packages/web/design-system/stories/*` | design-system | none |
| A database migration | `tools/db-migrations/migrations/**` | all but cache, config, design-system, object-storage, observability, story-starters, storyteller-publish, temporal-payloads | application, infrastructure, local Admin |
| The test support of Story Play | `packages/domain/story-play/test/fixtures/**` | api, story-play | none |
| The fake Stripe | `packages/commerce/billing/test/fixtures/**` | billing | application |
| A document | `**/*.md` | none | none |
| A starter story | `content/starter/**` | api | application |
| A built-in storyteller | `content/storyteller/**` | api, story-play, storyteller-evaluation, storyteller-publish | application |
| An evaluation case | `content/storyteller-evaluation/**` | storyteller-evaluation | application |
| A unit test of a repository hook | `.cursor/hooks/*.test.ts` | none | repository tools |
| A starter story that tests read | `packages/domain/story-starters/test/fixtures/**` | story-starters | none |

Turbo reads the lockfile by package, which the check does not repeat: a new version of an outside package also starts the suites of the units that use it. One that the root itself installs, which is a tool of the whole repository, starts everything, and so does another `engines`.

These are all the jobs. [ci-jobs.check.ts](../../scripts/repo-tools/ci-jobs.check.ts) compares them with the workflows: a job that is not listed, a suite without exactly one job, or another condition, command, time limit or trigger fails it. Each workflow starts on a pull request, on a push to `main` and by hand, except `Red main`, which follows the others, and `Advisories`, which starts once a day and by hand.

| Job | Runs | Stopped after | Suites | Command |
| --- | --- | --- | --- | --- |
| `docs` | always | 3 minutes | none | `pnpm docs:check` |
| `structure` | always | 3 minutes | none | the [structure gate](../../.agents/rules/code-quality.md#structure-gate) of the base |
| `Which tests the change can reach` | always | 2 minutes | none | `pnpm install --frozen-lockfile --prod --filter @offscreen/ci-scope`, `node tools/ci-scope/src/cli.ts` |
| `Static checks` | always | 7 minutes | none | `pnpm exec turbo run build typecheck typecheck:root lint lint:root --continue=dependencies-successful --concurrency=4`, `pnpm --filter @offscreen/design-system storybook:build`, `pnpm -s lint:deps` |
| `Static checks (formatting)` | always | 3 minutes | none | `pnpm format:check` |
| `Unit tests` | always | 7 minutes | none | `pnpm test:unit`, `pnpm test:unit:root` |
| `Integration tests (${{ matrix.units }})` | when reached | 10 minutes | every unit but design-system | `pnpm test:integration ${{ matrix.filters }}` |
| `Integration tests (components)` | when reached | 5 minutes | design-system | `pnpm --filter @offscreen/design-system test:integration` |
| `Integration tests (infrastructure, ${{ matrix.part }})` | when reached | 8 minutes | infrastructure | `pnpm exec turbo run test:integration:infra -- --exclude '${{ matrix.without }}'` |
| `Integration tests (repository tools)` | when reached | 5 minutes | repository tools | `pnpm exec turbo run test:integration:tools` |
| `End-to-end tests (${{ matrix.journeys }})` | when reached | 8 minutes | application, local Admin | `pnpm test:e2e:coverage`, `pnpm exec turbo run test:e2e:root` |
| `Everything needed has passed` | after all others | 2 minutes | none | `jq --exit-status` over the results of the other jobs |
| `Tell that main is red` | when `main` is red | 2 minutes | none | `node scripts/repo-tools/red-main.ts "$GITHUB_EVENT_PATH"` |
| `Tell of a new advisory` | once a day | 3 minutes | none | `node scripts/repo-tools/advisories.ts` |

Which test commands a job may hold is listed by [test-kinds.check.ts](../../scripts/repo-tools/test-kinds.check.ts), so a job cannot run a kind of test that is not its own.

### What runs locally

- **Quick checks only.** A push finds what does not compile, breaks a lint rule or is not formatted, and a requirement set that departs from its format, its tests or its folders. Everything else is [CI's](#what-ci-runs), which runs while the author goes on, so nothing runs in both places without need.
- **Only the tasks a change can reach.** Build, types, lint, dependency rules and unit tests are tasks of the [shared task cache](#best-effort). A task runs again, here and in CI, only when a file it reads differs, or when a build it waits for does.
- **A task waits for the builds it uses, and for no other.** These are the builds of its own unit and of the units that unit depends on. The tasks of the root wait for the API's build, and for the types of `tools/ci-scope`, which has no build and which the checks import. Those of local development also wait for the units whose build they import.

This table is exact, as the one of [what CI runs](#what-ci-runs), and is read the same way: the last row that names a file is its row. `its own` is every task of the unit that the file is in. `but` leaves tasks out. The root is what lies outside every unit.

[local-tasks.check.ts](../../scripts/repo-tools/local-tasks.check.ts) compares the table with what Turbo reports for each file, and the waiting with each unit's dependencies. It fails when a file reruns another set of tasks than its row says, so an input that is added, widened or lost is noticed. It cannot see a file that a test reads and nothing declares.

These are all the steps of a push, in their order. A push stops at the first step that fails, and each step that passes says how long it took.

| Step | Command |
| --- | --- |
| lockfile | `pnpm -s install --frozen-lockfile --lockfile-only --prefer-offline` |
| formatting | `formatting` |
| statements | `pnpm -s check:trace --target origin/main` |
| build | `turbo build --concurrency=4` |
| types and lint | `turbo typecheck typecheck:root lint lint:root --concurrency=2` |

`formatting` covers the changed files, and every file when the formatter's configuration or the lockfile changes. `turbo` runs tasks through the shared task cache.

[pre-push.check.ts](../../scripts/repo-tools/pre-push.check.ts) compares the list with the hook: a step that is added, left out, moved or given another command fails it, and so does one whose failure would not stop the push. It does not read what `formatting` and `turbo` do; the hook is a protected control, so a change of it is declared and reviewed.

| A change of | Files | Tasks that read it |
| --- | --- | --- |
| Whatever no later row names | `**` | lint of root, types of root |
| A unit | `{apps,packages/*,tools}/*/**`, `infra/development/**` | its own |
| The dashboards of Grafana | `infra/platform/observability/dashboards/**` | its own, lint of root, types of root |
| The settings of a unit | `{apps,packages/*,tools}/*/{turbo.json,tsconfig*.json,openapi.json,postcss.config.mjs,.gitignore,LICENSE*}` | its own, lint of root |
| A unit's manifest | `{apps,packages/*,tools}/*/package.json` | its own, lint of all |
| What a unit is tested with, and the stories of components | `{apps,packages/*,tools}/*/{test,e2e}/**`, `{apps,packages/*,tools}/*/{vitest,playwright}.config.ts`, `{apps,packages/*,tools}/*/**/*.{spec,test,stories}.{ts,tsx}` | its own but build |
| An integration test of a unit | `{apps,packages/*,tools}/*/**/*.integration.{ts,tsx}` | its own but build, unit tests |
| The screenshots of the design system | `packages/web/design-system/test/screenshots/**` | none |
| The styles that the lint of screens reads | `apps/web/app/globals.css`, `packages/web/design-system/src/styles/*.css` | its own, lint of all but lint of infra-development, lint of root |
| The lint rules | `oxlint*.config.ts`, `scripts/lint/**` | lint of all, types of root |
| The dependency rules | `.dependency-cruiser.cjs` | dependency rules of all, lint of root, types of root |
| A source of the API or of sign-in, which a test of the browser tests reads | `apps/api/src/**`, `packages/platform/authn/src/**` | its own, unit tests of web |
| A unit test there | `apps/api/src/**/*.spec.ts`, `packages/platform/authn/src/**/*.spec.ts` | unit tests of web, its own but build |
| The databases that tests start | `scripts/test-services.sh` | lint of root, types of root, unit tests of web |
| The rules of allowance rights | `infra/development/admin-allowance-grants.sql` | its own, unit tests of admin |
| The shape of telemetry | `infra/platform/observability/dev/collector.yaml` | lint of root, types of root, unit tests of model-execution, unit tests of story-play |
| The paths of the Web application | `apps/web/tsconfig.json` | its own, lint of root, dependency rules of all |
| The program of the dependency rules | `packages/foundation/config/bin/lint-deps.ts` | its own, dependency rules of all |
| The shared build and test setup | `packages/foundation/config/{typescript/*.json,unit-test/*,bin/unit-test-vitest.ts}`, `patches/**`, `.npmrc`, `.node-version`, `.gitattributes`, `pnpm-workspace.yaml`, `tsconfig.json` | all |
| The types that a unit's tests are checked with | `packages/*/*/tsconfig.test.json` | lint of root, its own but build |
| A document | `**/*.{md,mdc}` | none |
| A starter story that tests read | `packages/domain/story-starters/test/fixtures/**` | its own but build |
| The list of the browser tests, which a test compares with them | `apps/web/e2e/*.md` | unit tests |
| The requirements of Image Jobs, which its test reads | `packages/ai/image-jobs/REQ*.md` | unit tests |
| A starter story | `content/starter/**` | unit tests of story-starters |
| A built-in storyteller | `content/storyteller/**` | unit tests of storyteller, unit tests of storyteller-publish |
| An evaluation case | `content/storyteller-evaluation/**` | none |

### Verification

- **Truthful results.** A check reports PASS only when it ran and succeeded on the stated revision. PASS, FAIL, BLOCKED, NOT RUN and TIMEOUT are distinct. Nothing passes from empty results, a bare exit status or omitted cases; a blocked case is reported BLOCKED or NOT RUN; an absent optional subject is NOT RUN, never PASS; an unimplemented subject never returns empty success. A timeout is not proof that the work stopped.
- **Correct scope.** The static checks and unit tests of CI never depend on a selection of units: they ask for every unit's tasks and the task cache decides what runs, so an incomplete selection cannot pass a change unchecked. A report states what it does not cover.
- **Evidence tiers stay apart.** Source, fixture and live evidence are distinct: a fake or compiled-source test does not establish a real connection, a real paid request or a deployed application.
- **Explicit, bounded runs.** A verification run names its subject, profile, dependencies, time and resources, and refuses unknown subjects and unsupported combinations. Independent checks continue after a failure; dependent checks are blocked.
- **Owned, disposable targets.** Integration tests and native qualification use run-owned, isolated resources with exact identities, and never a tenant, a shared development store or a release service as a fallback. They refuse ambient credentials, stop on an unknown mutation outcome and clean up in reverse order; a failed cleanup fails the run.

### Local environments

- **Independent checkouts.** Each developer works on one workstation without sharing another developer's credentials, data or processes. Each checkout has its own identity, endpoints, credentials and data, so several checkouts run side by side, and its endpoints are reachable only from the workstation.
- **No mandatory always-on services.** Only the authoritative store starts by default; every other service starts on request. Daily development needs no orchestrator and no application containers.
- **A safe edit loop.** Rebuilding is incremental, a failed compile never replaces runnable output, and an edit never cuts off in-flight durable work. A clean build is available.
- **Explicit, preserving lifecycle.** The schema is applied only by an explicit step ([compatibility and delivery](compatibility-and-delivery.md#schema-changes)). Setup never regenerates an existing environment's secrets or data, stopping preserves data, and an uncertain shutdown or migration outcome is resolved before anything proceeds. Local lifecycle commands follow the [infrastructure lifecycle](observability-and-operability.md#infrastructure-lifecycle) rule.

## Invariants

- **Automated checks are provider-free.** No build, test, lint or CI check calls a model provider, even a nominally free route, needs a production or personal credential, or changes live infrastructure. Store integration uses only a disposable instance under separate authorization.
- **Every output has one owning task.** Two tasks never write the same output concurrently, a task never reads an output another task is writing, and a test task never rewrites a build output.
- **A build output holds only what the current sources produce.** No file from a removed or renamed source survives a build, so neither a stale output nor a cache entry that captured one hides a broken consumer.
- **A task's inputs are the files it reads, and only those.** A unit's top-level documentation (its README, requirements and contract) is an input only of a task that reads it, a build compiles no test source, so test sources are not its inputs, and a change no task reads misses no task's cache.
- **A cached result equals a fresh run** for every consumer. A cached task's inputs name every file it reads outside its unit that no dependency's task already covers. A task whose cache correctness is unproven is not cached, and tasks with external or live effects are never cached.
- **No check inherits debt.** No suppression baseline or allowance list exists for any check; what a check finds, its ordinary command reports.
- **Every unit meets a coverage floor.** A unit's line and branch coverage of its `src/**`, with test files, generated files, declarations, barrels and pure configuration or content excluded, is at least the floor of its kind, and the unit's coverage comes from its own `test:unit` run. Floors (lines/branches): foundation and commerce 90%/85%; domain, platform and ai 85%/75%; web logic 80%/70%; apps and tools 70%/60%. A floor is never lowered, and no exclusion or baseline is added, to pass; a gap is closed with tests of required behavior. Every unit's `test:unit` script collects coverage in the same run, so tests never run twice, and writes `coverage/coverage-summary.json`. One check owns the floors, [check-coverage](../../scripts/repo-tools/check-coverage.ts), a protected control run in the "Unit tests" job after the tests, and refuses a candidate in which a unit that met its floor on `main` falls below it, a unit below its floor has more uncovered lines or more uncovered branches than on `main` (removing covered code is no loss; adding uncovered code is, even when the percentage rises), or a unit with sources and tests has no summary. A unit below its floor is reported on every run until its gap is closed, never recorded as an allowance. Verified by [check-coverage.integration.ts](../../scripts/repo-tools/check-coverage.integration.ts).
- **The three kinds of test are never mixed.** [Testing](../../.agents/rules/testing.md) defines unit, integration and end-to-end tests; a test file's name says its kind: `*.spec.*` and `*.test.*` are unit tests, except under an `e2e/` folder, where `*.spec.*` is an end-to-end test. The root and every workspace name their test scripts `test:unit`, `test:integration` and `test:e2e` and have no other script whose name starts with `test`, except the root's `:root` form of each, which runs the tests of `infra/`, `scripts/` and `.cursor/`, its `test:e2e:ui`, which opens the end-to-end tests in a window, and its `test:e2e:coverage`, which also reports what they execute. A unit that holds a test file of a kind has the script of that kind.
  - **A short list of scripts.** Every test script is, word for word, one of the few that [test-kinds.check.ts](../../scripts/repo-tools/test-kinds.check.ts) lists for its kind, and each of them runs files named after that kind only. A new form is a visible change to that list.
  - **CI.** A job runs one kind of test, by the commands the same file lists for it, and its name starts with "Unit tests", "Integration tests" or "End-to-end tests".
  - **Static checks are not tests.** A check that reads the repository's own files and tests no code is named `*.check.*` and run by `pnpm docs:check`.
  - Verified by [test-kinds.check.ts](../../scripts/repo-tools/test-kinds.check.ts). It protects against mistakes, by comparing whole texts; it reads no shell, hook or program, so review holds what those start. `pnpm infra:verify`, an operator's report, and the design system's screenshot update run integration tests under other names.
- **The end-to-end tests need no preparation.** With the [workstation prepared](../guides/testing.md), its dependencies installed and Docker running, one command runs all of them and one opens them in Playwright's window. Each starts what the tests need (the browser, the test services, the application) and removes it when it ends, is interrupted or its terminal closes, so nothing is started by hand and no earlier run spoils a later one. A shell that holds a model provider's key is refused by name, so that no run can spend money. Two runs in one checkout are refused with the reason, and every checkout has its own.
- **The integration tests of every unit need no services started by hand.** With the [workstation prepared](../guides/testing.md), its dependencies and the test browser installed and Docker running, `pnpm test:integration` starts the test services when none are named in its environment, and removes them when it ends, fails, is interrupted or its terminal closes. Services that are already named, as in CI, are used and left alone. A run for chosen units (`--filter`) starts none, so that services started once serve many short runs. Without Docker the command stops before any test, with one message that says so. A second run in one checkout that would start services is refused with the reason.
  - Verified by [with-test-services.integration.ts](../../scripts/repo-tools/with-test-services.integration.ts).
- **What the end-to-end tests execute can be seen.** One command runs the journeys of participants and operators and reports, for every source file of the applications and packages, how much of it the running API, Worker, Web server and browser executed; a file nothing loaded counts as not executed, and generated and test files do not count. CI shows the totals of each unit with every run. The numbers show which journeys no test takes; they have no floor, because these tests prove journeys, and the floors belong to the unit tests. An ordinary run records nothing. The code of a Workflow, which Temporal runs in a sandbox of its own, is reported as not executed, and so is local Admin's own startup, because its launcher's test is not recorded. A record that a process did not write fails the report.
- **Unit tests are instant.** Every unit's `test:unit` script runs its cases through the one shared [unit test command](../../packages/foundation/config/REQUIREMENTS.md#required-behavior), never through a bare runner. `pnpm check` runs unit tests after typecheck and lint, never beside them, so that no case is slowed by them.
- **Test services are the pinned ones.** The disposable services of the integration and end-to-end tests are the images of the development services, and the Temporal CLI they hand out is used only when its digest is the pinned one. (inspection)
- **Test services are named only when all of them can be reached.** When Docker does not tell the port of one, the start fails, says which one and names no service, so that no test falls back on a default port, where a developer's own database may listen.
  - Verified by [test-services.integration.ts](../../scripts/repo-tools/test-services.integration.ts).
- **One owner per fact.** Each threshold, rule and covered scope has one configuration owner. Several tools enforce the same law only when each serves a distinct purpose.

## Bounds

**Limit:** a job of CI is stopped, and so does not pass, after the time in [the list of jobs](#what-ci-runs). Each limit is above the slowest run of the job without a cache, a stalled download excepted: that is to be stopped. A job that needs more is made faster; its limit is raised only with the owner's yes.

**Objective:** CI answers a change of documents within 2 minutes and a change that reaches everything within 7, from the start of its first job. No check compares this.

**Objective:** the checks of a push finish within 10 seconds on a workstation when no cached task has to run again, as for a document, and within 60 seconds for a change that reaches one or two units, when the shared task cache holds the target's results. The hook prints the time of each step; no check compares it. A cold run of every check may take longer. No limit is set for local resource use. Heavy repository-wide runs belong at qualification boundaries, not after each edit. Structural thresholds are policy owned by [code quality](../../.agents/rules/code-quality.md#structure-gate); toolchain versions are policy owned by the pinned manifests.

## Best effort

- **The shared task cache** decides what runs: a push and CI ask for every unit's tasks, and a task whose input hash is unchanged replays its cached result instead of running, so only what the change can reach runs. Every checkout of a workstation shares one task cache (Turbo's shared worktree cache, in the primary checkout), so a task that passed in one worktree is a hit in another, in the hooks, for the same inputs. CI keeps its own cache between runs, and in it only the results its last run used, because its jobs download it. A cache hit restores a unit's outputs over its existing ones, so a file left by a deleted source can survive a hit locally until the unit is built (`pnpm build --force`); CI always starts from a clean checkout.
- **Local hooks** (installed by `pnpm install`) run on every workstation. Pre-commit checks the staged files, and pre-push runs [the quick checks](#what-runs-locally). They are never bypassed. GitHub's protection of `main` enforces the pull request.

## Not required

- Remote caching, a second task orchestrator or a custom dependency graph.
- General test suites for repository tooling. Scripts that only support developers are fixed when they break; enforcement changes still carry their proof.
- Making an advisory pattern a rule, or replacing review judgment of duplicated state, speculative abstraction and change amplification.
- A workstation other than Linux, natively or under WSL.
