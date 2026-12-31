# Package shape | the inside of a TypeScript package and its tests

**Owns:** the folders, entries and root files of a package, and which test each kind of file has. **Does not own:** the services and kinds of file ([service structure](../../rules/service-structure.md)), or how a file is written ([TypeScript](typescript.md)).

## Packages | standard internal shape

Workspaces live at `packages/<family>/<leaf>/` in one of six families (domain, ai, commerce, platform, foundation, **web**) with a unique `@offscreen/<name>` identity; a family directory is navigation and never a workspace. Start as one cohesive package; split only for a concrete dependency, runtime, security or ownership reason, never for symmetry (no automatic core/server/contracts/web quartet) and never for size alone.

Every package uses this **fixed vocabulary**. Pick the name that matches what the code _is_; create a directory only when it holds real code (a few files may sit directly in `src/`).

| Kind of thing                            | Where it lives                                                                                                                                                                                                                                     |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Curated public API                       | `src/index.ts` (explicit named exports; no `export *` of internals) and declared `exports` subpaths; a re-exporting entry with no folder of its own is `src/public/<entry>.index.ts`                                                               |
| Behavior: operations, rules, conversions | `src/<feature>/`, one per [subject](../../rules/service-structure.md#where-a-folder-sits), nested or grouped by who uses it, named by domain meaning (`scenes/`, `documents/`, `reservations/`), as `*.service.ts`, `*.rules.ts` and `*.mapper.ts` |
| Runtime validators and inferred types    | `*.schema.ts` beside their feature, or `src/schemas/` for the browser-safe entry; a Zod schema and its `z.infer` type stay together                                                                                                                |
| Table declarations                       | `src/db/tables/<table>.table.ts`, one table per file, shared column types and checks in a file of their own, and nothing else in that folder; exported as `./db`                                                                                   |
| Queries and writes                       | `*.repository.ts` in the feature that uses them                                                                                                                                                                                                    |
| Temporal workflows                       | `src/worker/<name>.workflow.ts`: deterministic, sandbox-safe, no Node/SQL/provider imports; exported as `./workflows`                                                                                                                              |
| Temporal activities                      | `src/worker/<name>.activities.ts`: each calls one service method; exported as `./worker`; registered by the worker app                                                                                                                             |
| External integrations                    | `*.client.ts` in a folder named after the external system (`stripe/`, `fal/`); no `adapters/` folder                                                                                                                                               |
| Wiring                                   | One `src/<package>.module.ts` with `create<Package>Services`; the wiring of a separate entry sits in that entry's folder. Every wiring function starts with `create`                                                                               |
| Tests                                    | [Where a test file sits](../../rules/testing.md#where-a-test-file-sits); `test/integration/`, `test/fixtures/` and `test/public/` for what has no place beside its file                                                                            |

**Entries.** A reader finds the whole public surface of a package by opening its index files:

| Key in `exports`      | File                                                                                                      |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| `.`                   | `src/index.ts`. Every package has it                                                                      |
| `./db`                | `src/db/tables/index.ts`                                                                                  |
| `./schemas`           | `src/schemas/index.ts`, safe for the browser                                                              |
| `./worker`            | `src/worker/index.ts`                                                                                     |
| `./workflows`         | The `*.workflow.ts` itself, because Temporal bundles that file. The one exception to the sentence below   |
| `./testing`           | `src/testing/index.ts`, for test files only                                                               |
| Any other `./<entry>` | `src/<entry>/index.ts` when a folder of that name holds the code, otherwise `src/public/<entry>.index.ts` |

A file behind an `exports` key only re-exports.

**Every unit has the same root files:** `package.json`, `README.md`, `REQUIREMENTS.md`, `tsconfig.json`, `tsconfig.build.json` and `vitest.config.ts`. The two TypeScript files are the same in every server package; a difference carries a comment with its reason. Scripts have the same names everywhere: `build`, `typecheck`, `test:unit`, `test:integration` where there are such tests, `lint`, `lint:deps`. Settings of the process live in `config/`. An app starts in `main.ts`, a tool in `cli.ts`, and a separate thread or process of a package in `*.entry.ts`.

**Rules:**

- **Every file is one kind, named by its suffix,** and all logic is written as services with injected dependencies ([service structure](../../rules/service-structure.md)).
- **No dumping grounds.** `utils/`, `helpers/`, `common/`, `shared/`, `misc/`, `lib/`, `core/`, `base/`, `manager/`, `logic/`, `services/`, `types/`, `internal/` and `contracts/` are not default folders. A name is allowed only when it states one coherent responsibility, and `types.ts`/`utils.ts` files follow the same rule.
- **Framework vocabulary is part of the vocabulary.** For server-side packages the [kinds of file](../../rules/service-structure.md#the-kinds-of-file) are exhaustive. Names a framework or its mainstream community defines are allowed where that framework is used: `components/`, `hooks/`, `screens/`, `queries/` in `web/*` packages ([stack web](../web/stack-web.md#web-package-shape)); `*.module.ts`, `*.controller.ts`, `*.guard.ts` in Nest; `app/` route files in Next. Pick the name a professional using that stack would expect.
- **Packages own their data and operations** ([P4](../../../docs/architecture/solution-strategy.md#p4-one-owner-for-each-kind-of-state)). No generic repository shared by all tables; each feature has its own, with ordinary Drizzle/SQL, and the service that carries out the operation owns the transaction.
- **Domain services do not depend on Temporal** ([P7](../../../docs/architecture/solution-strategy.md#p7-durable-work-is-admitted-before-it-runs)). A workflow adapter never duplicates business logic, retries or provider accounting.
- **Browser safety** ([P3](../../../docs/architecture/solution-strategy.md#p3-the-browser-side-is-separate)): split server and browser-safe entrypoints through `exports` when a package serves both.
- **Barrels are navigation.** `index.ts` re-exports; it never hosts implementation, and barrel cycles are forbidden.
- **A package README** states purpose, public entrypoints, real navigation paths (2–5 starting symbols) and what the package refuses to own. Update it when owners, exports or boundaries change.
- **Existing layouts vary, and none is a precedent.** New code and materially changed operations follow this shape at once; a whole package is converted in a planned issue.

## Tests by kind of file

**By kind of file,** in every server workspace:

- **`*.service.ts`, `*.rules.ts`, `*.mapper.ts`, `*.schema.ts`, `*.state.ts`, `*.tool.ts`:** its own `*.spec.ts` beside it, always.
- **`*.repository.ts`, `*.client.ts`, `*.server.ts`:** integration tests against the real dependency, because a stub cannot show that a query or a provider call is right. A spec beside it is allowed for what it calculates itself.
- **`*.workflow.ts`, `*.activities.ts`:** integration tests against a Temporal test server: order, retries and cancellation are Temporal's work and ours together.
- **`*.entry.ts`:** none of its own; the integration test that starts it covers it.
- **`*.types.ts`, `*.table.ts`, `*.errors.ts`, `*.module.ts`, `index.ts`, `public/*.index.ts`:** none of their own; they declare or connect. The built package's exports are tested in `test/public/`.
- **`src/testing/`, a package's fakes:** one spec beside the fake's module, running the contract cases that the real thing also passes.
- **Scenarios across files, on a real dependency:** `test/integration/`, named for the behavior.
