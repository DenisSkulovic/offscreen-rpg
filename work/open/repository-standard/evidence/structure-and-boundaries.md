# Structure and boundaries of the server side: study

Date: 2026-12-25. Source state: the checkout at `d005de2ce6`. Read-only: nothing was built, run or installed. Counts are from a parser script over every non-test `.ts` file under `src/` of the 21 server packages, `apps/api`, `apps/worker` and both tools (837 files, so more than the 30-file sample asked for).

## Verdict

The main drawing is good and stricter than anything seen in the public repositories below: named services, one kind of file per suffix, and a file list checked by `pnpm check:trace`. None of them specifies every file. Do not replace it and do not add a second boundary tool. The sameness gap is at the edges the drawing does not describe: entry points and `exports`, the `db/` folder, compiled output layout, order inside a file, where types live, and a few folder names. Three written rules also disagree with the built and approved code. Fix those rules first, then add a small number of checks to the three tools already in place (`check:trace`, ESLint, dependency-cruiser). The conversion is mechanical: mostly moving declarations and files, no behaviour change.

## What other TypeScript monorepos do

FACT (official guidance):

- Turborepo: deployables in `apps/`, the rest in `packages/`; grouping folders are allowed (`packages/group/*`); each package has its own `exports`; do not reach across packages with `../` ([structure](https://turborepo.dev/docs/crafting-your-repository/structuring-a-repository)). It describes three package styles: just-in-time (source is exported), compiled (`dist`), publishable ([internal packages](https://turborepo.dev/docs/core-concepts/internal-packages)).
- Turborepo advises against TypeScript project references across packages and against `paths`, and prefers plain `tsc` ([TypeScript](https://turborepo.dev/docs/guides/tools/typescript)). Nx recommends the opposite on references: workspaces plus project references, kept by its generator ([Nx](https://nx.dev/docs/technologies/typescript/guides/switch-to-workspaces-project-references)). We follow Turborepo, which matches our runner.
- Nx draws boundaries with tags ("type" and "scope") and a lint rule listing who may depend on whom ([Nx](https://nx.dev/docs/features/enforce-module-boundaries)). Our families plus `.dependency-cruiser.cjs` do the same job.
- The TypeScript handbook shows libraries with `rootDir: "src"`, `outDir: "dist"` ([options](https://www.typescriptlang.org/docs/handbook/modules/guides/choosing-compiler-options.html)). The TypeScript team's wiki suggests roughly 5 to 20 projects when using references ([performance](https://github.com/microsoft/TypeScript/wiki/Performance)); we do not use references, so our 30+ packages are not bound by that.

FACT (real repositories, seen in their file trees and `package.json` files through the GitHub API):

| Repository                                          | Server code is organised as                                                                                                                                                                                    | Package output              | `index.ts` among `.ts` files |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ---------------------------- |
| [Medusa](https://github.com/medusajs/medusa)        | one package per module (`packages/modules/cart/src/{models,services,migrations,types}`)                                                                                                                        | `dist`                      | 1648 of 12308                |
| [n8n](https://github.com/n8n-io/n8n)                | large `cli` package plus feature modules; a written [module template](https://github.com/n8n-io/n8n/blob/HEAD/scripts/backend-module/backend-module-guide.md) of suffixed files                                | `dist`                      | 870 of 29269                 |
| [Twenty](https://github.com/twentyhq/twenty)        | one server package, `engine/core-modules/<feature>/`, then folders by kind (`utils/`, `constants/`, `dtos/`)                                                                                                   | not checked                 | 42 of 33430                  |
| [Immich](https://github.com/immich-app/immich)      | layers (`controllers/`, `services/`, `repositories/`); a `BaseService` whose constructor takes every repository ([source](https://github.com/immich-app/immich/blob/HEAD/server/src/services/base.service.ts)) | app                         | 11 of 1284                   |
| [Novu](https://github.com/novuhq/novu)              | feature folders, one folder per use case (`*.usecase.ts`, `*.command.ts`)                                                                                                                                      | `dist`                      | 695 of 10845                 |
| [Vendure](https://github.com/vendurehq/vendure)     | `core` package by layer (`api/`, `service/`, `entity/`) plus plugin packages                                                                                                                                   | `dist`                      | 67 of 3528                   |
| [Documenso](https://github.com/documenso/documenso) | few large packages; `lib/server-only/<subject>/`                                                                                                                                                               | source (`main: ./index.ts`) | 21 of 2499                   |
| [Cal.com](https://github.com/calcom/cal.diy)        | `packages/features/<feature>/`; API app with modules                                                                                                                                                           | source (`main: index.ts`)   | 374 of 5040                  |

JUDGMENT:

- They agree on: `apps` or one server app apart from libraries; grouping by feature in the newer code; kind suffixes (`.service`, `.module`, `.repository`, `.controller`).
- They disagree on: source or compiled packages (source is less setup, but no cached build and errors surface in the consumer); many index files or few (easy imports against slow tools and hidden cycles); layers or features (layers are easy to find at first and grow into Immich's everything-knows-everything constructor).
- None of the eight has a dependency-cruiser file in its tree (checked by file name only).

## Findings, by value

### 1. Three written rules do not match the approved code

FACT:

- [architecture boundaries](../../../../.agents/rules/architecture-boundaries.md#packages--standard-internal-shape), [stack server](../../../../.agents/rules/stack-server.md) and [packages/README](../../../../packages/README.md) say workflows live in `src/workflows/` and activities in `src/activities/`. No package has either folder. Story Play has `src/worker/` with `./worker` and `./workflows`, and its approved file list says so.
- The same rules say integrations live in `src/adapters/<name>/`. One package does (`document-collections/src/adapters/mastra-filesystem/`); billing `stripe/`, images `fal/`, authn `better-auth/`, models `execution/transport/` do not.
- [service structure](../../../../.agents/rules/service-structure.md#the-service-list) says one to four services is normal. Real: story-play 22, document-collections 11, model-execution 8, usage 7, stories 7, storyteller 6.
- The API tree in stack server lists neither `openapi/` nor `observation/`'s real contents and shows `app.ts / app.module.ts` as the only roots; there are also `start-api.ts`, `start-release-api.ts`, `dev-main.ts`, `admin-dev-main.ts`.

JUDGMENT: an agent that follows the rule builds a different machine from the one that exists. Change the rules to the approved code (`worker/`, integration folders named after the system). This also obeys "folders are nouns, files are kinds". Temporal's samples use `workflows/` and `activities/` ([sample](https://github.com/temporalio/samples-typescript/tree/main/monorepo-folders)), but it requires no layout; the file suffix already says the kind. Enforced by: `check:trace` folder and file tables (already).

### 2. Entry points and `exports` have no single shape

FACT: see the divergence table rows 1 to 5. A subpath may point at a folder `index.ts`, a `public/*.index.ts`, a table file, a schema file, a rules file or a module file.

JUDGMENT: one rule: every `exports` key points at a file whose only job is re-exporting. A reader then finds the whole public surface by listing index files. Enforced by: `check:trace` (it already reads units; add "each `exports` target is an index file").

Barrels: index files cost type-check and test time when they are large and used inside the same package ([Atlassian](https://www.atlassian.com/blog/atlassian-engineering/faster-builds-when-removing-barrel-files): about 75% fewer build minutes after removal, at the price of less controlled public APIs). We need them only at package edges. FACT: `text-versioning/src/store/` imports its own `../index.js` in 7 places. Enforced by: extend the dependency-cruiser rule `web-package-one-entry` to all packages.

### 3. Order inside a file is free

FACT (parser counts):

| Question                                                               | Counts                                             |
| ---------------------------------------------------------------------- | -------------------------------------------------- |
| Rules and mapper files: private helpers against exports                | helpers first 41, exports first 12, interleaved 35 |
| Top-level functions in rules and mappers                               | declarations only 145, arrows only 23, mixed 84    |
| Class files with constants and types above the class                   | constants first 15, types first 9, mixed 2         |
| Types declared after the class                                         | 4                                                  |
| Classes: a public method after a private one                           | 9                                                  |
| Classes: a field after the constructor                                 | 10                                                 |
| Object types: files with `interface` / with `type X = Readonly<{…}>`   | 213 / 30                                           |
| File starts with a `//` header, a `/**` comment, or directly with code | 102 / 71 / 612                                     |
| Files over 300 lines (services may reach 500)                          | 16                                                 |
| Files at most 200 lines                                                | 771                                                |

JUDGMENT: take one order, the one the service rule already uses for methods: public first, helpers after, in the order called. [Google's TypeScript style](https://google.github.io/styleguide/tsguide.html) fixes imports-then-code, prefers function declarations for named functions and interfaces for object shapes; it leaves member order open. Enforced by:

- ESLint core [`func-style`](https://eslint.org/docs/latest/rules/func-style) `declaration` with `allowTypeAnnotation`.
- [`@typescript-eslint/member-ordering`](https://typescript-eslint.io/rules/member-ordering) (already installed; `as-written` inside a group): fields, constructor, public methods, private methods.
- One `no-restricted-syntax` selector for `Readonly<{…}>` aliases (the stylistic preset already asks for `interface`; the wrapper slips past it).
- Top-level order (exports before helpers, nothing but functions after the first function): about 20 lines in `check-trace-kinds.ts`, which already parses every file. [perfectionist](https://perfectionist.dev/rules/sort-classes) can also do it with `type: 'unsorted'` groups, but it is a new dependency for one rule.

### 4. Where a type lives is not stated

FACT: 259 types are exported from service, repository, client, rules, mapper, state and tool files; 131 are imported by another file (rules 84 of 122, services 11 of 64). There are also 81 `*.types.ts` files. The kind table says `*.types.ts` holds "types shared by several files of one feature", so the 131 are arguably violations.

JUDGMENT: state the ordinary convention instead of moving 131 types: a type that is the input or result of a function or method lives in that file, above it; a type owned by no one operation and used by several files goes in `*.types.ts`. Conversion near zero. Enforced by: review only.

### 5. Errors and classes

FACT: `entitlements/src/feature.service.ts` declares `class ChangeIdTaken extends Error` beside the service. `check:trace` refuses functions beside a class, not a second class. Also two classes in `apps/api/src/host/redis.client.ts`, `modules/auth/owner-tag.guard.ts`, `db/src/testing/scripted-database.client.ts`.

JUDGMENT: one class per file, except `*.errors.ts`. Enforced by: ESLint core `max-classes-per-file`, off for `*.errors.ts`.

### 6. The package list, judged

FACT: non-test source lines and runtime consumers (imports found in the code):

- Large: story-play about 11,900 (131 files, 22 services, 11 workspace dependencies; used by API, worker, 4 web packages); document-collections 8,500 (API, stories, story-play); usage 5,700 plus 1,100 of `testing/` (story-play, model-execution, admin).
- Small: pricing 39 (billing only); cache 270 (API, worker); temporal-payloads 380 (API, worker); entitlements 520 (no runtime consumer, only migrations); content-packages 680 (API only); object-storage 500; authn 690.
- Apps: `apps/worker` depends on story-play as its only product package; `apps/api` on 14 packages.

JUDGMENT: keep the list. Our law ("split only for a concrete dependency, runtime, security or ownership reason") is the right test and matches the ports idea that a boundary names a purpose ([Cockburn](https://alistair.cockburn.us/hexagonal-architecture/)) and the slice idea of keeping together what changes together ([Bogard](https://www.jimmybogard.com/vertical-slice-architecture/)).

- Do not split story-play by size. Its folder table already forbids folder cycles and unlisted imports, which gives the package-like walls without a second transaction boundary. Split when a part gains its own consumer, its own tables or its own process. The same for document-collections.
- Pricing fails the "two consumers or a boundary" test on size alone, but it owns what is sold, which is a separate owner. Keep it; do not use it as a pattern.
- Entitlements without a consumer is an intended capability not yet used, not a reason to remove it.
- Challenge to an owner decision (small): "usually one to four services" is not how the large packages came out. Either drop the number or make it a trigger: above eight, the service list states why this is still one package. Recommended: the trigger.

NestJS: one folder per capability with its module and controller matches [Nest's own guidance](https://docs.nestjs.com/modules). Temporal: thin activities, deterministic workflows that import activity types only, and a worker app that only registers match the [docs](https://docs.temporal.io/develop/typescript/workflows/basics). Both apps are sound.

## Divergences

"Units" means packages and apps with server code.

| #   | Question                    | Variants today                                                                                                                                                                                                                                                 | One answer                                                                                             | Why                                         |
| --- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| 1   | What is `.`                 | `src/index.ts` (most); `usage/src/public/reads.index.ts`; none in `agents`, `models`                                                                                                                                                                           | Every package has `.` and it is `src/index.ts`                                                         | One place to start reading                  |
| 2   | What `./db` points at       | `db/tables/index.ts` (usage, story-play, storyteller); `db/index.ts` (document-collections, model-execution); a table file (billing, entitlements `db/tables/x.table.ts`; admin, stories, authn `db/x.table.ts`; text-versioning `store/stored-text.table.ts`) | `src/db/tables/index.ts`                                                                               | Already the written rule                    |
| 3   | Where tables live           | `db/tables/` (5 packages); `db/` (authn, stories, admin, document-collections, model-execution); beside the feature (text-versioning)                                                                                                                          | `db/tables/<name>.table.ts`; nothing else in `db/tables/`; queries in the feature                      | Written rule; same drawing                  |
| 4   | What `./schemas` points at  | `schemas/index.ts` (admin, story-play, document-collections); a schema file (authn, billing, stories, storyteller)                                                                                                                                             | `src/schemas/index.ts`                                                                                 | Adding a second schema changes no `exports` |
| 5   | Other subpaths              | `./config` to a rules file, `./startup`, `./pool-metrics`, `./agent-tracing` to module files (observability); `./store` via `public/`; `./execution`, `./turn`, `./composition` to folder indexes                                                              | `src/<x>/index.ts` when folder `x` holds the code, else `src/public/<x>.index.ts`                      | Entry files only re-export                  |
| 6   | Compiled layout             | `dist/src/…` (most); `dist/…` (cache, temporal-payloads)                                                                                                                                                                                                       | `rootDir: "src"` in `tsconfig.build.json`, so `dist/…` everywhere. See the note below                  | TypeScript handbook layout; shorter paths   |
| 7   | `tsconfig.json`             | `types: ["node"]` set or not; `declaration` false or missing; `lib: ES2024` in three; `rootDir` missing (worker); no `exclude` (storyteller-publish); extra `tsconfig.test.json` (billing, story-play)                                                         | Two identical files per unit; a difference has a comment                                               | Copy-paste drift                            |
| 8   | Vitest                      | the shared server config; three extend it with a reason (api, authn, story-play)                                                                                                                                                                               | Keep                                                                                                   | Already right                               |
| 9   | Dependency versions         | `catalog:` for toolchain; `zod` written as `4.6.7` in 25 manifests; `db`, `usage` list `@offscreen/config` as a peer                                                                                                                                           | Every version used twice is in the pnpm catalog                                                        | One place to upgrade                        |
| 10  | Wiring names                | `create<X>Services`; `createDatabase`, `createTextStore`; `composeAgent`, `bindLocalTool`, `composeStoryPlayConfig`, `scriptedDatabase`, `databaseOver`, `fakeUsage`, `withPoolMetrics`; returns `StoryPlay` where others return `<X>Services`                 | `create<Thing>`; the package's main one is `create<Package>Services` returning `<Package>Services`     | Find wiring by name                         |
| 11  | Wiring location             | `src/<package>.module.ts`; per feature (cache, db, observability); inside an entry folder (agents, models)                                                                                                                                                     | At `src/` root for `.`; inside the subpath's folder for that subpath; one for each entry               | Matches the entry it serves                 |
| 12  | `*.module.ts` in `apps/api` | Nest module classes; plain functions (`request-pipeline`, `rate-limit`, `local-inspection`)                                                                                                                                                                    | Accept both, say so in the rule                                                                        | Renaming buys nothing                       |
| 13  | Integration folder          | `adapters/mastra-filesystem/`; `stripe/`, `fal/`, `better-auth/`, `transport/`                                                                                                                                                                                 | Folder named after the system; no `adapters/`                                                          | Four of five                                |
| 14  | Process settings folder     | `config/` (api, worker, authn); `configuration/` (billing)                                                                                                                                                                                                     | `config/`; `configuration/` only for a product thing (stories)                                         | One word per idea                           |
| 15  | Folder naming               | nouns (`profiles/`, `attempts/`); `writing/`, `reading/`; `creating-a-story/`, `changing-a-profile/`, `reading-a-profile/`, `selecting-a-profile/`                                                                                                             | A noun or one activity word; no `-a-<thing>` (the package names the thing)                             | Low value; owner approves folders           |
| 16  | Executable entry            | `*.entry.ts` (db, billing, worker threads); `main.ts` (api, worker); `cli.ts` (storyteller-publish); `start-*.ts`, `*-main.ts` (api)                                                                                                                           | `main.ts` for an app, `cli.ts` for a tool, `*.entry.ts` inside a package                               | Already what `check:trace` accepts          |
| 17  | Errors                      | `*.errors.ts` (29 files); inline class (entitlements)                                                                                                                                                                                                          | `*.errors.ts`                                                                                          | Finding 5                                   |
| 18  | Requirement file name       | `REQUIREMENTS.md`; `CONTRACT.md` (models, text-versioning, entitlements)                                                                                                                                                                                       | `REQUIREMENTS.md`                                                                                      | Same name, same place                       |
| 19  | Requirement section order   | Services and Files after Required behavior (most); before it (images, model-execution); at the end (worker)                                                                                                                                                    | Purpose, Required behavior, Services, Files, Owned data, Invariants, Bounds, Best effort, Not required | `check:trace` can hold the order            |
| 20  | README head                 | ``# `@offscreen/x` — text``; `…: text`; `# @offscreen/x`; `# Billing`; `# Offscreen API`. Requirements line plain, bold, or absent                                                                                                                             | `# @offscreen/x`, then `Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).`                             | Greppable                                   |
| 21  | Test folders                | `test/{public,integration,fixtures}` (most); loose files (observability, config, db-migrations); `test/host/` (api); `test/qualification/` (text-versioning)                                                                                                   | The three folders; another one is named in the testing rule                                            | Same map everywhere                         |
| 22  | Private members             | `private` (all); `#` in `usage/src/transaction/finance-lock.state.ts`                                                                                                                                                                                          | `private`, unless a comment says why a runtime-private field is needed                                 | Google style                                |

Note on row 6: this is the widest change. `dist/src` is written in about 25 manifests and 59 other tracked files (dependency-cruiser rules, e2e support, infra scripts, `Dockerfile.api`, Helm templates). Converting only cache and temporal-payloads to `dist/src` is far cheaper and equally uniform. Recommended: the conventional `dist/`, as its own change; the cheap way is a fair fallback. Danger in either: a dependency-cruiser rule with a stale path matches nothing and passes silently (`usage-composition-importers`, `usage-administration-importers`), so break each rule on purpose once after the move. The Helm templates cannot be tried without a cluster.

## Enforcement

| Tool                 | Add                                                                                                                                                                                                             | Leave to review                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `check:trace` (ours) | each `exports` target is an index file; `./db` and `./schemas` paths; README head; requirement file name and section order; the fixed `package.json` script names; tables only in `db/tables/`; top-level order | whether a file keeps to its row |
| ESLint (installed)   | `func-style`, `member-ordering`, `max-classes-per-file`, the `Readonly<{…}>` selector                                                                                                                           | where a type belongs, names     |
| dependency-cruiser   | no import of one's own package index; after row 6, update `dist` paths                                                                                                                                          | whether a boundary is right     |
| pnpm                 | `catalogMode: strict` ([catalogs](https://pnpm.io/catalogs))                                                                                                                                                    |                                 |
| knip                 | nothing new                                                                                                                                                                                                     |                                 |

Not recommended: [sherif](https://github.com/QuiiBz/sherif) and syncpack (their main check, one version per dependency, is done by the catalog); publint and arethetypeswrong (for published packages; all of ours are private); perfectionist (one rule's worth).

## Proposed rule text

Package boundary and entries:

- A package exists for a second consumer, or a different runtime, security or data owner. Its size alone neither creates nor splits one.
- A package with more than eight services says in its Services section why it is still one package.
- Every package has `.`, and it is `src/index.ts`.
- Every `exports` target is a file that only re-exports: `src/index.ts`, `src/<folder>/index.ts` or `src/public/<name>.index.ts`. `./workflows` is the one exception and may target a `*.workflow.ts`.
- `./db` is `src/db/tables/index.ts`. `./schemas` is `src/schemas/index.ts`.
- A file never imports its own package's index; it imports the file it needs.
- A table is declared in `src/db/tables/*.table.ts`, and nothing else lives there.
- Temporal code of a package lives in `src/worker/`, exported as `./worker` and `./workflows`.
- A folder for an external system is named after the system. There is no `adapters/` folder.
- The main wiring function is `create<Package>Services` and returns `<Package>Services`; every other wiring function starts with `create`.

Inside a file, in this order:

- Imports; exported types; local types; constants; the class or the exported functions; private helpers.
- No `//` header. A comment that explains a file is a `/** */` on its first export.
- One class per file, except `*.errors.ts`.
- In a class: fields, constructor, public methods, private methods in the order they are called.
- A named top-level function is a `function` declaration.
- An object shape is an `interface`; a `type` is for unions and derived types.
- The input and result types of a function live in its file, above it. A type no one function owns and several files use goes in `*.types.ts`.

Every unit:

- Root files: `package.json`, `README.md`, `REQUIREMENTS.md`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`.
- `README.md` starts with `# @offscreen/<name>` and then `Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).`
- Test folders are `test/public/`, `test/integration/`, `test/fixtures/`.
- Scripts have the same names in every unit: `build`, `typecheck`, `test:unit`, `test:integration` (when it has integration tests), `lint`, `lint:deps`.

### Server package

```text
packages/<family>/<name>/
  package.json  README.md  REQUIREMENTS.md
  tsconfig.json  tsconfig.build.json  vitest.config.ts
  src/
    index.ts                    # the "." entry: re-exports only
    <name>.module.ts            # create<Name>Services
    <subject>/                  # one folder per service, a noun
      <subject>.service.ts      # the operations, as steps
      <subject>.repository.ts   # its queries
      <subject>.rules.ts        # its decisions
      <subject>.mapper.ts       # its shape conversions
      <subject>.schema.ts       # server-only validators
      <subject>.types.ts        # types no single function owns
      <subject>.errors.ts
      <subject>.service.spec.ts # tests beside their file
    <system>/                   # an external system: <system>.client.ts
    schemas/index.ts            # "./schemas": browser-safe
    db/tables/index.ts          # "./db"
    db/tables/<name>.table.ts
    worker/index.ts             # "./worker"
    worker/<name>.workflow.ts   # "./workflows"
    worker/<name>.activities.ts # create<Name>Activities
    public/<entry>.index.ts     # an entry with no folder of its own
    testing/index.ts            # "./testing": test files only
  test/{public,integration,fixtures}/
```

A part appears only when there is something in it.

### API app

```text
apps/api/
  package.json  README.md  REQUIREMENTS.md  openapi.json
  tsconfig.json  tsconfig.build.json  tsconfig.release.json  vitest.config.ts
  src/
    main.ts                     # release entry
    start-api.ts  start-release-api.ts  dev-main.ts  admin-dev-main.ts
    app.ts                      # createApp
    app.module.ts               # the root Nest module
    config/                     # env.schema.ts, env.rules.ts
    host/                       # the process: connections, drain, exit
    health/                     # health.module.ts, health.controller.ts
    http/                       # middleware, pipes, limits/, problems/
    observation/                # request logs, metrics, traces
    openapi/                    # the generated description
    modules/<capability>/
      <capability>.module.ts
      <capability>.controller.ts  # one per route family
      <capability>.providers.ts   # only when shared by controllers
      <capability>.guard.ts       # only when the capability needs one
  test/{public,integration,host,fixtures}/
```

### Worker app

```text
apps/worker/
  package.json  README.md  REQUIREMENTS.md
  tsconfig.json  tsconfig.build.json  vitest.config.ts
  src/
    main.ts                     # starts the host on the environment
    worker.module.ts            # wiring before telemetry
    hosting.module.ts           # wiring after telemetry; the roles by name
    config/                     # env.schema.ts, env.rules.ts, env.errors.ts
    host/                       # life of the process: start, health, stop
    host/queue/                 # the Temporal task queue
    host/queue/observation/     # what is recorded about each unit
    roles/<role>.module.ts      # builds one role from packages
    roles/<role>-*.{rules,mapper,client,types}.ts
  test/{public,integration,fixtures}/
```

## Size of the conversion

Files touched per unit. "Arrows": a top-level arrow function to turn into a declaration. "Order": a helper stands before an export. These two overlap. "Other": `//` header or `Readonly<{…}>` alias. Entry, db and README changes are listed by name.

| Unit                              | Arrows | Order | Other   | Entry, folder, document moves           |
| --------------------------------- | ------ | ----- | ------- | --------------------------------------- |
| story-play                        | 21     | 12    | 11      | README                                  |
| document-collections              | 13     | 14    | 3       | `./db` and tables, `adapters/`          |
| usage                             | 14     | 9     | 4       | `.` entry                               |
| agents                            | 10     | 10    | 44      | `.` entry                               |
| api                               | 13     | 6     | 19      | README                                  |
| models                            | 9      | 10    | 20      | `.` entry, rename CONTRACT              |
| storyteller                       | 9      | 6     | 1       | `./schemas`                             |
| admin                             | 7      | 5     | 3       | `./db`, tables                          |
| model-execution                   | 8      | 4     | 4       | `./db`, tables, section order           |
| stories                           | 7      | 2     | 2       | `./db`, `./schemas`, folder name        |
| worker                            | 2      | 5     | 14      | section order                           |
| billing                           | 3      | 2     | 0       | `./db`, `./schemas`, `config/`          |
| images                            | 0      | 6     | 0       | section order                           |
| authn                             | 1      | 0     | 3       | `./db`, `./schemas`, generator path     |
| observability                     | 0      | 3     | 1       | four subpaths                           |
| storyteller-publish, db           | 1 each | 3, 2  | 0       | tsconfig                                |
| entitlements                      | 2      | 0     | 0       | `./db`, class split, rename CONTRACT    |
| text-versioning                   | 2      | 0     | 0       | `./db`, 7 self-imports, rename CONTRACT |
| content-packages, object-storage  | 1, 0   | 1, 1  | 0, 1    | none                                    |
| cache, temporal-payloads, pricing | 0      | 0     | 1, 0, 0 | `dist` layout for the first two         |

Totals: 124 files with arrows, 101 with order, 132 other; perhaps 250 distinct files after overlap, most changes mechanical. Every file move also edits that package's file list. The `dist` change (row 6) is extra, as sized above. Suggested order: rules text, then entries and `db/` per package, then ESLint rules switched on with the fixes in one change, then `dist`.

## Not verified

- No build, lint, test or install ran. None of the proposed lint or check rules was tried; the hit counts are from my script and a linter may count differently.
- Public repositories: read from file trees and a few `package.json` files of their default branch on the study date; their import rules inside lint configs were not read.
- `catalogMode: strict` is from memory of the pnpm documentation (the linked page was not opened) and was not tried; the sherif rule list is from its README.
- Whether `tsconfig.test.json` in billing and story-play is still used.
- Web packages were outside this study except as consumers.
