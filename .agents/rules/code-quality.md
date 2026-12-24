# Code quality | readable, strongly typed and safe implementation

**Owns:** how code, public types, schemas, queries and tests are written once placed: readability, convention tiers, TypeScript, dependencies and the structure gate. **Does not own:** the construction rules and who decides ([AGENTS.md](../../AGENTS.md)), where code lives ([architecture boundaries](architecture-boundaries.md)), proof ([verification](verification.md)), or what the quality system as a whole must guarantee ([engineering environment](../../docs/system/engineering-environment.md)).

Clean formatting, a passing compiler or green tests are not a readability or security review.

**Stack conventions:** load only the one matching the code you touch: [web](stack-web.md) (Next.js, React, client state; its opening names the two files for data and for interface), [data](stack-data.md) (PostgreSQL, Drizzle, migrations, Redis) or [server](stack-server.md) (Nest, HTTP, authorization, async, SDKs, Temporal, configuration, observability).

## The tired-engineer test

> Can a tired mid-level or even junior engineer who does not know this codebase understand what the code is doing and what the names mean? Or do they have to squint, mumble a few swear words and ask their AI agent to explain it in simple words?

**(B) Everything you write or materially change passes this test before you hand it off:** names, functions, files, folders, types, tests, comments, error and log messages, READMEs, and the prose of design proposals and issue records. The reader knows the language and can look up a framework. They have not read our design proposals, rules, issue records or chat history.

Reread your own work as that reader, top to bottom:

1. **Names alone:** from the folder, file and function names, can they guess what each does and where to look next? A wrong guess is worse than none.
2. **One pass:** can they follow the normal path and the failure path without a design document or five files in their head?
3. **Say it aloud:** explain the code in one or two plain sentences. If those words are clearer than the names in the code, put them in the code.
4. **Safe change:** could they fix a small bug here without silently breaking a rule they could not see?

Any "no" means the work is not finished. Fix it with, in order: a better name, a more direct shape (fewer layers, hops and invented concepts), then a short comment that says why. A comment, README or glossary does not rescue a confusing name or structure you can still change.

**Examples.** Each row is a pattern to recognize, not a banned-word list.

| Makes the reader squint                                                               | Reads at once                                              | Why                                  |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------ |
| `processData(payload)`, `handle(ctx)`                                                 | `chargeForScene(sceneUsage)`                               | Says what happens to what.           |
| `resolveCurrentDisposition(op)`                                                       | `getRefundStatus(payment)`                                 | Everyday words for an everyday idea. |
| `authority`, `fence`, `projection` used alone                                         | `canEditStory`, `expectedRevision`, `storyListRow`         | Name the actual thing.               |
| `flag`, `ok`, `status2`                                                               | `isPublished`, `hasEnoughBalance`                          | A boolean reads as a question.       |
| `timeout`, `amount`, `hash`                                                           | `timeoutMs`, `amountCents`, `draftContentHash`             | Unit, and which one.                 |
| `story-play-orchestration-facade.ts`                                                  | `start-scene.service.ts`                                   | A file is named for what is inside.  |
| A function whose only job is `return false` to record that one concept is not another | One comment where the decision is made, or a negative test | A rule is not a fake operation.      |
| `a ? b ? c : d : e`                                                                   | Guard clauses with early returns                           | Read top to bottom.                  |
| Handler → coordinator → manager → executor, each forwarding                           | Handler calls the operation                                | Every hop is a file to open.         |

```ts
// Squint: what is checked, what do the booleans mean, what does null mean?
const r = await check(u, s, true, false);
if (!r) return null;

// Reads at once.
const story = await findStoryForOwner(userId, storyId);
if (!story) return { kind: 'not-found' };
```

**What the test does not ask for.** Not "dumb it down" and not "short files". Established framework, SQL, security and money terms (`transaction`, `idempotency key`, `optimistic lock`) are expected: the reader can look them up, unlike a word we invented. Hard problems should show their difficulty where it happens. Never remove a guarantee or check to make code read easier.

**Existing code.** Apply the test to what you write and to the names and functions you materially change; no unrelated rewrite or repository-wide rename. If nearby code in your scope fails it, fix it when local and safe, otherwise raise it ([code that does not comply](service-structure.md#code-that-does-not-comply)); never imitate it. Renaming a persisted or published name (table, column, API field, workflow or activity type, event, environment variable, package export) is a contract change: raise it, do not slip it in.

## Convention tiers

Conventions here and in the stack files carry a tier. All of them stand above patterns observed in the code ([code that does not comply](service-structure.md#code-that-does-not-comply)).

| Tier                             | Meaning                                                                                                              | Deviation                                                                                                                                                                                                                                                             |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **B — binding invariant**        | Protects correctness, security, data, money, a public boundary or an [architecture law](architecture-boundaries.md). | Not by local choice. A violation is a finding at the severity its consequence earns ([review policy](review-policy.md#finding-severity-and-blocking)); architecture laws are High.                                                                                    |
| **D — selected project default** | The mainstream choice this repository made so code looks the same everywhere.                                        | Where a tool enforces it, only as an inline exception naming the rule and its reason. Otherwise with a one-sentence reason in the design proposal, issue record or PR (a measured need, a framework constraint, an approved design). An unexplained deviation is Low. |
| **A — advisory pattern**         | Good practice and examples.                                                                                          | Use judgment; not a finding by itself.                                                                                                                                                                                                                                |

Unmarked guidance is advisory. An approved design's specific contract wins over a D or A convention; a conflict with a B convention is reported, not silently resolved.

## TypeScript conventions

- **(D) Files and folders:** `kebab-case`, except framework-mandated names (`page.tsx`, `route.ts`, `*.module.ts`).
- **(D) Identifiers:** `PascalCase` for types, interfaces, classes, React components and Storybook story exports; `camelCase` for functions, variables and members; `SCREAMING_SNAKE` only for module-level immutable constants and env names. A key keeps the spelling of the database column, JSON field or provider field it copies, including this repository's own published JSON. The linter allows those spellings on object and type keys because it cannot tell a copied key from an invented one; a key this repository invents stays `camelCase`, and review holds that. An unused binding may be `_` or `_name`. No `I`/`T` prefixes (generics may be `T`, `TItem`). Acronyms as words: `userId`, `httpUrl`, `ApiClient`. Booleans read as predicates. Zod: `storySchema` beside `type Story = z.infer<typeof storySchema>`.
- **(D) Program entries:** a file executed as a program may start with a Node shebang and may call `process.exit` to set its status. A library does not. The process hosts (`apps/api` lifecycle, `apps/worker` main, `apps/web` instrumentation) are programs for this rule.
- **(D) Exports:** named exports; default exports only where a framework requires them. No `export *` from a package entry point.
- **(B) Services and kinds of file:** server-side logic is written as named service classes with injected dependencies, and every file is one kind named by its suffix ([service structure](service-structure.md)). Pure rules and mappers are functions, grouped by topic. No static-only classes.
- **(D) Unions over `enum`:** string-literal unions or `as const` objects with a derived type; no `enum` or `namespace`. A `switch` over a union ends with an exhaustiveness check (`const unreachable: never = value`).
- **(B) Errors:** throw `Error` instances (subclasses with a `name`, and `{ cause }` when wrapping), never strings or plain objects. Catch variables are `unknown`. Expected business outcomes (refused, conflict, not found, limit reached) are returned as discriminated results; unexpected failures throw. Do not swallow an error to return `null` or `[]`; log once where it is handled, not at every layer.
- **(D) Absence:** `undefined` for optional values; `null` where the data model or JSON contract uses it. Never both for one field.
- **(D) Time and money:** `Date` in code, ISO-8601 UTC strings across JSON; integer minor units or decimal strings for money, never `number` arithmetic on currency.
- **(D) Imports:** `import type` for type-only imports; package names, never relative paths, across packages ([P5](../../docs/architecture/solution-strategy.md#p5-public-surfaces-are-deliberate)).
- **(B) The compiler is a correctness boundary.** Do not weaken `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` or `noImplicitOverride`, and do not use `@ts-ignore`, `any`, `!`, unchecked `as` or `eslint-disable` to silence a design problem. Disabling a correctness-boundary rule is itself an error (`@typescript-eslint/no-explicit-any`, `no-non-null-assertion`, `no-unsafe-*`, `ban-ts-comment`, `no-deprecated`, and `n/no-unsupported-features/*`). A double assertion (`x as unknown as T`, also through `any` or `never`) and `x as never` are lint errors: it tells the compiler nothing it can check. Narrow with a guard or validator, or give the dependency the narrow type the code uses; a test fake satisfies that type structurally. A demonstrably necessary exception to a project-default (D) rule is scoped to the smallest site, explained and tested.
- **(B) External values are `unknown` until validated:** provider and LLM JSON, tool requests, HTTP bodies, stored and migrated JSON. Parse at the trust boundary with the existing validators, then pass typed values inward. A type assertion is not validation.
- **(D) Model states so invalid combinations are hard to build:** discriminated unions for accepted, refused, held, conflict and uncertain outcomes, not strings and boolean combinations. Infer obvious local types.
- **(B) Authority stays visible.** Reads and writes keep caller permissions, tenant and story scope, locks, idempotency, retries and spend limits. A helper named like authorization is not proof of it; trace inputs to the actual enforcement and its negative tests.
- Async, SDK and timeout rules: [stack server](stack-server.md#async-typescript-and-external-sdks). Where this file is silent, follow the [Google TypeScript Style Guide](https://google.github.io/styleguide/tsguide.html).

## Dependencies

- **(D)** Prefer the platform (Node, Web APIs, framework), then one established, maintained, typed library per job, then a small local function. Before adding, check maintenance, license, security record, runtime cost and whether it is already in the lockfile. One library per job across the repository (Zod for validation, Pino for logging, Drizzle for SQL, `redis` for Redis); a second needs a stated reason.
- **(D)** Declare dependencies in the package that imports them, pinned to exact versions; shared identical pins may use pnpm `catalog:` references (a catalog migration needs full and pruned frozen-install equivalence). Do not add a dependency to replace a few readable lines.
- **(B)** No vendor `dist` patching unless the standard-first exception path is followed ([law step 4](architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure)).

## Design and human readability

The [tired-engineer test](#the-tired-engineer-test) is the bar; these habits meet it. Write ordinary idiomatic code and use native types, calls, lifecycle and errors directly. A thin adapter may enforce a real invariant; do not wrap SDKs for symmetry, future flexibility or mocking. A material architectural shortfall goes back to the tech lead; do not silently build a custom framework or weaken a guarantee.

1. **One responsibility at a useful size.** Keep orchestration (I/O order, authorization, transactions, retries) apart from computation (validation, mapping, sizing) when their invariants differ. Keep persistence, provider wiring and policy checks in their existing owners. Avoid both thousand-line mixed loops and one-line helper sprawl. Never split a transaction, lock or error mapping only to shorten a function.
2. **Plain domain names.** Name a function for what it does, a file for what it contains and a package for what it owns. Invent a term only for a distinction existing words cannot express. A conceptual distinction alone does not justify a new abstraction, module or package.
3. **Readable control flow.** Guard clauses, named predicates and finite state switches; no nested ternaries, deep anonymous callbacks or repeated structural casts. Split around semantic phases, not line counts.
4. **Comments explain intent and invariants, not syntax:** an authority boundary, an ordering requirement, a retry or idempotency rule, a security consequence, or why a simpler-looking alternative is wrong. In a long orchestration function, one short plain comment per phase (`// 1. Load the owned story and reject a stale revision.`), including branch and failure decisions, lets a reader skim it; skip obvious code and update the comments in the same diff as the control flow. Short JSDoc for exported complex contracts and non-obvious side effects. A comment must stay true when the code changes.
5. **Few, findable files.** From the package README a reader reaches the entry point, handler, domain owner and durable effects in about two steps. No generic `utils.ts`, `service.ts` or `types.ts` dumping grounds: a file has a name and a [kind](service-structure.md#the-kinds-of-file). A Nest handler reads as authorize, parse, delegate, map result; a SQL operation shows who owns the transaction, which rows lock and its idempotency rule. These are roles, not layers to create. Never move SQL out of a transaction for folder aesthetics.
6. **Reviewable diffs.** No unrelated style rewrites. Format changed files with the repository Prettier. The repository uses two-space indentation; no whole-repository whitespace changes.

**Moves and renames.** In a restructuring issue the developer does the routine moves, renames and import cleanup, but does not decide new package boundaries, transaction or auth semantics, public API shape, migrations or retry behavior. Keep the existing behavioral, SQL, authorization and replay tests; do not write tests for moved private helpers.

## Replacing and retiring code before production

This project has no production compatibility obligation by default; who may replace and remove what is in [AGENTS.md](../../AGENTS.md#before-you-change-code-every-role). No `legacy` or `v2` names, deprecated aliases, dual dispatch, old flags, compatibility exports or dead tests kept just in case. Versioned persisted contracts are not legacy because they are old.

Before removing, confirm actual consumers and incoming assignments, then update callers, exports, dependency declarations, tests, comments and docs in the same issue. Retire tests by the guarantee they prove ([retirement table](verification.md#retiring-code-and-its-tests)).

Temporary coexistence needs a concrete obligation (a live consumer, a data migration, recovery or concurrent construction): record the path, reason, owner and removal trigger in the issue record or owning contract. A possible future rollback, a theoretical consumer or avoiding deletion is not a reason. Never erase applied migrations, weaken authority, destroy recovery evidence or remove an intended feature or infrastructure as cleanup; those are owner decisions.

## Structure gate

`pnpm check:structure` compares your work with the merge base with `origin/main`. Run it while you build and before every handoff; every construction subtask runs it.

- **Blocked mechanically:** a new structural violation in production source, in `tools/`, `scripts/` or `infra/` (tests excluded), a new cognitive-complexity violation (15) in any production or tooling source (tests excluded), a new duplicated block of 15 lines and 100 tokens or more (jscpd), more violations of a rule in a file, a Knip finding in a workspace not listed in `knip-inherited.json` (new workspaces included), an inherited-debt allowance that grows, a workspace compiler configuration below the shared strictness, and any change to a quality control. Inline `eslint-disable` cannot bypass the count.
- **Reported, not blocking:** violations that existed when the rule reached that code (cognitive complexity everywhere; every structural rule in `tools/`, `scripts/` and `infra/`) and existing clones. The gate prints their number, compares each file's count with the target's, and refuses any increase; they are not baselined. Fixing them is ordinary work and lowers the number.
- **Visible, needing judgment:** the gate prints before and after values of unsuppressed diagnostics in changed files, so an over-limit function that gets worse is seen though the count stays the same. The pairing is approximate (by rule and message, not function identity), so read it as a lead. It also lists Knip findings in the files you touched in inherited workspaces; a new finding there does not block until the workspace is clean and leaves the list. `pnpm repo:footprint --base <ref>` shows net growth per package.
- **Review only:** duplicated state ownership, repeated checks within one boundary, shallow or speculative abstractions, change amplification and splitting cohesive files to escape a limit ([review policy](review-policy.md#what-every-review-checks)).

**Pruning is not allowance.** After you fix inherited debt, `pnpm check:structure --prune` removes the fixed entries so the baseline only shrinks; the gate fails until you do. The same applies to `knip-inherited.json`, the workspaces that still had unused production code when Knip became blocking: a workspace that is clean or deleted must leave the list, and an empty list is `[]`, not a missing file. Pruning removes only a workspace that a complete Knip analysis found clean; a failed analysis or a malformed report fails the gate before either allowance file changes. No issue, a tooling issue included, may add or raise an allowance: every file and rule count stays at or below the target's, and with authorization also at or below the reviewed revision's. A rule introduced with inherited violations needs its own owner decision. The gate refuses control changes before `--prune` writes anything. Merges run the target's copy of the gate ([Git lifecycle](git-lifecycle.md#structure-gate-at-merge)).

**Quality controls are owner-controlled.** The gate refuses a change to any of them without an authorized tooling issue (`CONTROL_FILES` and `settings()` in the gate):

- **Whole files:** `eslint.quality.config.mjs`, `eslint.config.mjs`, `.dependency-cruiser.cjs`, `knip.json`, the empty `eslint.code-suppressions.json`, `scripts/repo-tools/check-structure.mjs`, `.githooks/pre-push`, `.github/workflows/structure.yml` and `code.yml`, `turbo.json`, `.prettierrc.json`, `.prettierignore`, `.node-version`, `.npmrc`, and `packages/foundation/config` (`typescript/` and `package.json`).
- **Fields:** the root `check:structure`, `lint`, `lint:root`, `lint:deps`, `format:check`, `typecheck`, `typecheck:root`, `build`, `test:unit`, `test:integration` and `test:e2e` scripts; root `packageManager` and `engines`; the `packages` globs of `pnpm-workspace.yaml`; and how ESLint and its plugins, `globals`, typescript-eslint, Knip, dependency-cruiser, Prettier, TypeScript, Turborepo and `yaml` are declared (root manifest, catalogs, overrides, patches) and resolved in `pnpm-lock.yaml`, compared as parsed content. A pnpm selector counts when it names a tool at any position, so an override of a tool's own dependency is a control too.
- **Effective compiler strictness:** every `tsconfig*.json`, new ones included, must resolve through TypeScript's own `extends` handling with every member of TypeScript's strict family in effect (`noImplicitAny`, `strictNullChecks`, `useUnknownInCatchVariables` and the rest, whether set by `strict` or individually) and `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `noImplicitOverride` on; a configuration that cannot be resolved is refused, and one that compiles nothing (a solution file, or no sources yet) is judged once it has inputs. A conventional new workspace extending the shared configuration needs no authorization.
- **The allowances** in `eslint-suppressions.json` and `knip-inherited.json` may only shrink, as above. The Knip list holds exact workspace directories, sorted and unique; no issue may add one, and authorization never restores a retired entry.

Other dependency, catalog and package-manifest edits are not controls. Review still owns a package's own test and task scripts, compiler input coverage, package-level task overrides and the transitive dependency closure: the gate keeps the tools from changing silently; it is not a supply-chain guarantee and does not prevent every adversarial bypass. Only a selected tooling or harness issue whose selection covers the controls changes them, bound to its reviewed revision at the merge ([Git lifecycle](git-lifecycle.md#structure-gate-at-merge)). Two suppression domains exist: `eslint-suppressions.json` is the structure gate's inherited-debt baseline, read only by `check:structure` (ESLint loads it from the working directory by default); `lint:root` passes `--suppressions-location eslint.code-suppressions.json`, a deliberately empty file, and each workspace's `lint` task runs in its own directory, where no suppression file exists, so ordinary lint never inherits structural debt. Never add entries to the empty file; the gate refuses any change to it or to those commands without an authorized tooling issue, and refuses entries in it even with one.

An issue that changes the gate or its controls also runs `pnpm exec vitest run --project=integration check-structure`, the small witness for control authority; product issues do not.

**Do not game it.** Never edit a control to pass, split a cohesive file, hide logic or delete a needed test to satisfy a number. A Knip finding is a lead, not permission to delete: check consumers, runtime discovery, intended library interfaces and protected capabilities first. Meeting the numbers does not make a design good.

**Size budgets.** Handwritten production modules aim for at most 300 lines, a service file (`*.service.ts`) for at most 500, and functions for 60 substantive lines and four parameters, a service's constructor for [at most six](service-structure.md#how-a-service-is-written); the gate enforces these mechanically, and anything above 500/100 needs a strong source-specific reason and a look at a simpler shape before it grows further.

## Tests, barrels and production/test boundaries

- **Name tests for the behavior they prove**, not issue IDs or work-item prefixes (`redis-connection.integration.ts`, not `cache03-strategies.integration.ts`); a unit test's file has the name of the file it tests.
- **(B) Specification tests carry their requirement IDs.** The title begins with the IDs of the statements it proves, then states the behavior: `it('ST-12 rejects a stale revision')`, `test('TV-8 TV-9 a corrupt frame fails and returns no text')`. Implementation tests carry no ID ([tests are specification](verification.md#tests-are-specification)). Requirement IDs are not issue IDs: they name a maintained statement, not a piece of work.
- **(D) Test conventions.** [Where a test file sits](testing.md#where-a-test-file-sits) names and places it. `it` states the behavior; one behavior per test, no shared mutable state. Vitest is the test runner of TypeScript; `node:test` runs only the old installers under `infra/`, until they retire, and the tests of `@offscreen/config`, whose commands serve both runners. UI tests follow [Testing Library](https://testing-library.com/docs/guiding-principles/); browser tests use [Playwright](https://playwright.dev/docs/best-practices) with user-facing locators.
- **(B) Test the real boundary, and only the boundary, for real.** SQL, transactions, locks and migrations are proven against real PostgreSQL; decisions are separated from them and proven by unit tests ([testing](testing.md)). In a unit test replace HTTP at the network boundary with MSW or the owning package's fake, not by mocking `fetch` inside the unit; a local server is an integration test. No paid provider calls in automated tests. Every authorization rule has a negative test (other user, missing session).
- **Test growth is reviewed like source growth.** Add the tests the behavior needs; remove redundant or noisy ones.
- **`index.ts` barrels are navigation.** Re-export stable surfaces; keep logic in named modules.
- **Production code does not import test helpers.** Imports from `test-stores`, `fixtures`, `test`, `tests` or `__tests__` in production code are a coupling smell; type-only imports may stay where policy allows.

## Verification and handoff

Before handoff, reread the complete resulting functions and files, not just your diff, and run:

- `pnpm check:structure`;
- Prettier on changed files (`pnpm exec prettier --check <files>`);
- the affected package's typecheck and focused normal and negative tests at the [verification point](verification.md#verification-points) the issue's verification plan assigns.

Report each as PASS, FAIL or NOT RUN; claim PASS only for a command you ran. Before a high-risk merge to an exposed or release boundary, include source review of permission, money, revision fences, publication and crash or retry behavior.

**Handoff self-check:** does the result pass the [tired-engineer test](#the-tired-engineer-test)? Are trust boundaries and domain interfaces explicit? Is each responsibility in its existing owner, and each fact owned once? Do comments keep the why? Do important negative cases have an owner? What did you remove, and what did the gate's magnitude report show for the files you changed?

**Escalation.** If a prescribed approach produces a large, deeply nested, mixed-responsibility module, do not split it cosmetically or call it healthy because it compiles. Stop with the file, function, size and a proposed semantic seam; the tech lead decides.

**No self-approval by prose.** Docs explain, the compiler and gate catch mechanical problems, and source review plus negative tests establish whether a security boundary holds. None substitutes for another; a source-inspected diff is not a passed test.

## Source-health diagnostics

Numeric hot spots trigger review, not automatic refactoring. The [structure gate](#structure-gate) shows violations and their magnitude in changed files, `pnpm repo:footprint --base <ref>` shows per-package growth, and `pnpm lint:deps` checks dependency direction ([repository structure](../../REPOSITORY-STRUCTURE.md)); a green dependency check does not establish internal modularity. Review integrated hot spots periodically during heavy construction and before an epic merges to `main` ([repository maintenance](../references/repository-maintenance.md)). When moving code, keep authorization, revision, transaction and outbox, idempotency, provider-delivery and settlement fences. Record confirmed findings with source revision and owner in a scoped design proposal or issue; there is no automatic refactor queue.
