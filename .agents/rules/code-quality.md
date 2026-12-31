# Code quality | readable, strongly typed and safe implementation

**Owns:** the readability bar for code and for diffs, the tiers of a convention, lint, dependencies, replacing code before production and the structure gate. **Does not own:** how TypeScript is written ([TypeScript](../stacks/typescript/typescript.md)), the [construction rules](construction.md) and who decides ([AGENTS.md](../../AGENTS.md#who-decides)), where code lives ([architecture boundaries](architecture-boundaries.md)), proof ([verification](verification.md)), or what the quality system as a whole must guarantee ([engineering environment](../../docs/system/engineering-environment.md)).

**Stack conventions:** load only what matches the code you touch: [web](../stacks/web/stack-web.md) (its opening names the two files for data and for interface), [data](../stacks/postgres/stack-data.md) (PostgreSQL, Drizzle, migrations, Redis) or [server](../stacks/nest/stack-server.md) (Nest, HTTP, authorization, async, SDKs, Temporal, configuration, observability).

## The tired-engineer test

> Can a tired mid-level or even junior engineer who does not know this codebase understand what the code is doing and what the names mean? Or do they have to squint, mumble a few swear words and ask their AI agent to explain it in simple words?

**(B) Everything you write or materially change passes this test before you hand it off:** names, functions, files, folders, types, tests, comments, error and log messages, READMEs, and the prose of design proposals and issues. The reader knows the language and can look up a framework. They have not read our design proposals, rules, issues or chat history.

Reread your own work as that reader:

1. **Names alone:** can they guess from folder, file and function names what each does and where to look next? A wrong guess is worse than none.
2. **One pass:** can they follow the normal path and the failure path without a design document or five files in their head?
3. **Say it aloud** in one or two plain sentences. If those words are clearer than the names in the code, put them in the code.
4. **Safe change:** could they fix a small bug here without silently breaking a rule they could not see?

Any "no" means the work is not finished. Fix it with, in order: a better name, a more direct shape (fewer layers, hops and invented concepts), then a short comment that says why. A comment, README or glossary does not rescue a confusing name or structure you can still change.

Patterns to recognize, not a list of banned words:

| Makes the reader squint                                             | Reads at once                                                       |
| ------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `processData(payload)`, `handle(ctx)`                               | `chargeForScene(sceneUsage)`: what happens to what                  |
| `resolveCurrentDisposition(op)`                                     | `readRefundStatus(payment)`: everyday words                         |
| `authority`, `fence`, `projection` used alone                       | `canEditStory`, `expectedRevision`, `storyListRow`: the thing       |
| `flag`, `ok`, `status2`                                             | `isPublished`, `hasEnoughBalance`: a boolean is a question          |
| `timeout`, `amount`, `hash`                                         | `timeoutMs`, `amountCents`, `draftContentHash`: unit, and which one |
| `story-play-orchestration-facade.ts`                                | `start-scene.service.ts`: what is inside                            |
| A function that only returns `false` to tell two concepts apart     | A comment where the decision is made, or a negative test            |
| `a ? b ? c : d : e`; `check(u, s, true, false)` that answers `null` | Guard clauses; `return { kind: 'not_found' }`                       |
| Handler → coordinator → manager → executor, each forwarding         | The handler calls the operation: every hop is a file to open        |

**What it does not ask for.** Not "dumb it down" and not "short files". Established framework, SQL, security and money terms (`transaction`, `idempotency key`, `optimistic lock`) are expected: they can be looked up, unlike a word we invented. Hard problems show their difficulty where it happens. Never remove a guarantee or check to make code read easier.

**Existing code.** Apply the test to the names and functions you materially change; no unrelated rewrite or repository-wide rename. Nearby code in your scope that fails it is fixed when that is local and safe, otherwise raised ([code that does not comply](service-structure.md#code-that-does-not-comply)), never imitated. Renaming a persisted or published name (table, column, API field, workflow or activity type, event, environment variable, package export) is a contract change: raise it, do not slip it in.

## The scroll test

> Can the owner scroll through the diff once, without stopping to decode a line, and say what changed, where and in what way?

**(B) Every pull request passes it.** The owner skims every diff to approve it, and that works only when everything ordinary can be passed over and only the unusual stands out:

- **The file list tells the story.** A file whose name does not say why it is in the diff is misnamed or does not belong there.
- **Ordinary code looks ordinary.** The same kind of file has the same order, names and shape as its neighbors, in the most common form of the language and framework. A clever or merely different way costs a stop, even when it is shorter.
- **The top of a file says what happens.** The public method reads as the steps; the details are below it.
- **Nothing in the diff is noise.** Do not reorder, rename, restyle or reformat what the change does not need. A file that moves and changes much moves first, in a mechanical pull request; otherwise GitHub shows one file deleted and another added.
- **A new pattern is announced.** It is accepted as a change of its rule first, and the description names its first use. Meeting one unannounced is a finding.

When code can only be followed with an explanation beside it, change the code ([pull requests](pull-requests.md#when-the-owner-comments)).

## Convention tiers

Conventions here and in the stack files carry a tier. All of them stand above patterns observed in the code.

- **B, binding invariant:** protects correctness, security, data, money, a public boundary or an [architecture law](architecture-boundaries.md). No deviation by local choice. A violation is a finding at the severity its consequence earns ([review policy](review-policy.md#finding-severity-and-blocking)); architecture laws are High.
- **D, selected project default:** the mainstream choice this repository made so that code looks the same everywhere. Where a tool enforces it, deviate only by an inline exception naming the rule and its reason; otherwise with a one-sentence reason in the design proposal, issue or PR (a measured need, a framework constraint, an approved design). An unexplained deviation is Low.
- **A, advisory pattern:** good practice and examples. Use judgment; not a finding by itself. Unmarked guidance is advisory.

An approved design's specific contract wins over a D or A convention; a conflict with a B convention is reported, not silently resolved.

## Lint

**What a tool can judge, lint refuses; a written rule alone is not enough.** An agent reads a rule once and drifts from it, while a refusal comes at the moment of the mistake.

- **Lint each file as you finish it:** the [lint of one file](../project/PROJECT.md#commands), from the root of the repository. It takes about two seconds and lays out the SQL for you. The commit hook lints every staged file.
- **Read the message and do what it says.** It names what is wrong, what to write instead and the rule that says why. Change the design it points at, not the spelling that trips it: a swallowed error does not become right when it is caught more narrowly.
- **When a message is wrong, the rule is corrected** in a tooling issue, with the case it misjudged as its test. The code is not bent and the rule is not disabled around it.
- **The rules of form cannot be disabled,** and no comment configures a rule. A project default may be disabled on one line with its reason, as `eslint-disable-next-line`. A comment in Oxlint's own spelling, or with a rule under another name than the configuration's, is refused, so that one search finds every exception. No folder has a lint configuration or an ignore file of its own.
- **`oxlint.server.config.ts` holds the form of server code:** [TypeScript](../stacks/typescript/typescript.md), [SQL](../stacks/postgres/sql.md) and [the form of a test file](testing.md#the-form-of-a-test-file). Its `CONVERTED` list names the units that have the whole form. Converting a unit adds its line, and no line is ever removed.
- **A mistake found twice in review becomes a lint rule** when a tool can see it: a message that instructs, one case it refuses and one it accepts.

## Dependencies

- **(D)** Prefer the platform (Node, Web APIs, framework), then one established, maintained, typed library per job, then a small local function. Before adding, check maintenance, license, security record, runtime cost and whether it is already in the lockfile. One library per job across the repository (Zod for validation, Pino for logging, Drizzle for SQL, `redis` for Redis); a second needs a stated reason. Do not add one to replace a few readable lines.
- **(B)** The same order holds for the repository's own tooling: a maintained tool comes before a script of ours, and a script states what no tool could do (the owner's own rule).
- **(B)** A new tool is finished when it is named where people and agents look for it: the guide of its subject, and the [commands](../project/PROJECT.md#commands) or the table of what to load (the owner's own rule).
- **(D)** Declare dependencies in the package that imports them, pinned to exact versions; shared identical pins may use pnpm `catalog:` references (a catalog migration needs full and pruned frozen-install equivalence).
- **(B)** No vendor `dist` patching unless the standard-first exception path is followed ([law step 4](architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure)).

## Design and human readability

These habits meet the [tired-engineer test](#the-tired-engineer-test). Use native types, calls, lifecycle and errors directly. A thin adapter may enforce a real invariant; do not wrap SDKs for symmetry, future flexibility or mocking. A material architectural shortfall goes back to the tech lead: no silent custom framework, no weakened guarantee.

1. **One responsibility at a useful size.** Keep orchestration (I/O order, authorization, transactions, retries) apart from computation (validation, mapping, sizing) when their invariants differ, and persistence, provider wiring and policy checks in their existing owners. Avoid both thousand-line mixed loops and one-line helper sprawl. Never split a transaction, lock or error mapping only to shorten a function.
2. **Plain domain names.** A function is named for what it does, a file for what it contains, a package for what it owns. Invent a term only for a distinction existing words cannot express; a conceptual distinction alone does not justify a new abstraction, module or package.
3. **Readable control flow.** Guard clauses, named predicates and finite state switches; no nested ternaries, deep anonymous callbacks or repeated structural casts. Split around semantic phases, not line counts. Remove a mechanism that nothing needs, but do not compress code that is only wordy: fewer lines are not a goal (the owner's own rule).
4. **Comments explain intent and invariants, not syntax:** an authority boundary, an ordering requirement, a retry or idempotency rule, a security consequence, or why a simpler-looking alternative is wrong. A long orchestration function has one short plain comment per phase (`// 1. Load the owned story and reject a stale revision.`), branch and failure decisions included, updated in the same diff as the control flow. Short JSDoc for exported complex contracts and non-obvious side effects. A comment must stay true when the code changes.
5. **Few, findable files.** From the package README a reader reaches the entry point, handler, domain owner and durable effects in about two steps. No generic `utils.ts`, `service.ts` or `types.ts`: a file has a name and a [kind](service-structure.md#the-kinds-of-file). A Nest handler reads as authorize, parse, delegate, map result; a SQL operation shows who owns the transaction, which rows lock and its idempotency rule. These are roles, not layers to create. Never move SQL out of a transaction for folder aesthetics.
6. **Format changed files with the repository Prettier** (two-space indentation); no whole-repository whitespace changes.

**Moves and renames.** In a restructuring issue the developer does the routine moves, renames and import cleanup, but does not decide new package boundaries, transaction or auth semantics, public API shape, migrations or retry behavior. Keep the existing behavioral, SQL, authorization and replay tests; do not write tests for moved private helpers. Whenever code moves, keep the fences for authorization, revision, transaction and outbox, idempotency, provider delivery and settlement.

## Replacing and retiring code before production

This project has no production compatibility obligation by default; who may replace and remove what is in the [construction rule](construction.md). No `legacy` or `v2` names, deprecated aliases, dual dispatch, old flags, compatibility exports or dead tests kept just in case. Versioned persisted contracts are not legacy because they are old.

Before removing, confirm actual consumers and incoming assignments, then update callers, exports, dependency declarations, tests, comments and docs in the same issue. Tests retire by the guarantee they prove ([retirement table](verification.md#retiring-code-and-its-tests)).

Temporary coexistence needs a concrete obligation (a live consumer, a data migration, recovery or concurrent construction): record the path, reason, owner and removal trigger in the issue or owning contract. A possible future rollback, a theoretical consumer or avoiding deletion is not a reason. Never erase applied migrations, weaken authority, destroy recovery evidence or remove an intended feature or infrastructure as cleanup; those are owner decisions.

## Structure gate

The [structure gate](../project/PROJECT.md#commands) compares your work with the merge base with `origin/main`. Run it while you build and before every handoff; every construction subtask runs it.

- **Blocked:** in production source, `tools/`, `scripts/` and `infra/`, tests excluded: a new structural violation, a new cognitive-complexity violation (15), and more violations of a rule in a file than before. Also a new duplicated block of 15 lines and 100 tokens or more; a Knip finding in a workspace not listed in `knip-inherited.json`, new workspaces included; an inherited allowance that grows; a workspace compiler configuration below the shared strictness; and any change to a quality control. An inline `eslint-disable` does not bypass the count.
- **Reported, not blocking:** violations that existed when the rule reached that code (cognitive complexity everywhere; every structural rule in `tools/`, `scripts/` and `infra/`), and existing clones. They are not baselined: the gate prints their number and refuses any increase in a file. Fixing them is ordinary work.
- **Visible, needing judgment:** the gate prints the size of unsuppressed diagnostics in changed files, before and after, so that an over-limit function that gets worse is seen. The pairing is approximate (by rule and message), so read it as a lead. Knip findings in the files you touched in inherited workspaces are listed too, and do not block until the workspace leaves the list.
- **Review only:** duplicated state ownership, repeated checks within one boundary, shallow or speculative abstractions, change amplification and splitting cohesive files to escape a limit ([review policy](review-policy.md#what-every-review-checks)).

**Allowances only shrink.** `eslint-suppressions.json`, read by this gate alone, and `knip-inherited.json`, the workspaces that still had unused production code when Knip became blocking, hold inherited debt. After you fix some, its [cleanup](../project/PROJECT.md#commands) removes its entries, and the gate fails until you do. A clean or deleted workspace leaves the Knip list; the list holds exact workspace directories, sorted and unique, and an empty one is `[]`, not a missing file. No issue, a tooling issue included, adds, raises or restores an allowance. A rule introduced with inherited violations needs its own owner decision. A failed or malformed Knip analysis fails the gate before either file changes, and a changed control is refused before `--prune` writes anything.

**Quality controls are owner-controlled.** They are the files and manifest fields that decide admission: among them the configuration of lint, format, Knip, dependency-cruiser and Turborepo, the shared compiler configuration, the gate and coverage scripts, the pre-push hook, the structure and code workflows, the root check scripts, how the quality tools are declared and resolved, and the strictness of every `tsconfig*.json`. The gate's own source is the list: `CONTROL_FILES`, `settings()`, `STRICT_FAMILY` and `STRICTER` in [check-structure.mjs](../../scripts/repo-tools/check-structure.mjs). An override of a tool's own dependency counts too. A conventional new workspace that extends the shared compiler configuration needs no authorization.

- Only a selected tooling or harness issue whose selection covers the controls changes them, bound to its reviewed revision at the merge ([Git lifecycle](git-lifecycle.md#structure-gate-at-merge)). It also runs `pnpm exec vitest run --project=integration check-structure`; product issues do not.
- Other dependency, catalog and manifest edits are not controls. The gate keeps the tools from changing silently and does not prevent every bypass, so review still owns a package's own test and task scripts, what its compiler reads, package-level task overrides and the transitive dependencies.

**Do not game it.** Never edit a control to pass, split a cohesive file, hide logic or delete a needed test to satisfy a number. A Knip finding is a lead, not permission to delete: check consumers, runtime discovery, intended library interfaces and protected capabilities first. Meeting the numbers does not make a design good.

**Size budgets.** Handwritten production modules aim for at most 300 lines, a service file (`*.service.ts`) for at most 500, and functions for 60 substantive lines and four parameters, a service's constructor for [at most six](service-structure.md#how-a-service-is-written). The gate enforces these; anything above 500/100 needs a strong source-specific reason and a look at a simpler shape before it grows further.

## Tests, barrels and production/test boundaries

[Testing](testing.md) owns the kinds, places, form and stubs of tests. In addition:

- **Name test files for the behavior they prove,** not issue IDs or work-item prefixes; a unit test's file has the name of the file it tests.
- **(B) Specification tests carry their requirement IDs** at the start of the title ([cases](testing.md#cases)). They name a maintained statement, not a piece of work.
- **(D)** Vitest is the only runner of unit and integration tests; no file imports `node:test`. UI tests follow [Testing Library](https://testing-library.com/docs/guiding-principles/); browser tests use [Playwright](https://playwright.dev/docs/best-practices) with user-facing locators.
- **(B)** SQL, transactions, locks and migrations are proven against real PostgreSQL, decisions by unit tests. In a unit test HTTP is replaced at the network boundary with MSW or the owning package's fake, not by mocking `fetch` inside the unit; a local server is an integration test. No paid provider calls in automated tests. Every authorization rule has a negative test (other user, missing session).
- **Test growth is reviewed like source growth.** Remove redundant or noisy tests.
- **`index.ts` barrels are navigation.** Re-export stable surfaces; keep logic in named modules.
- **Production code does not import test helpers** (`test-stores`, `fixtures`, `test`, `tests`, `__tests__`); type-only imports may stay where policy allows.

## Verification and handoff

Before handoff, reread the complete resulting functions and files, not just your diff, and run:

- the structure gate;
- Prettier on changed files ([format](../project/PROJECT.md#commands));
- the affected package's typecheck and focused normal and negative tests at the [verification point](verification.md#verification-points) the issue's verification plan assigns.

Report each as PASS, FAIL or NOT RUN; claim PASS only for a command you ran. Docs explain, the compiler and gate catch mechanical problems, and source review plus negative tests establish whether a security boundary holds. None substitutes for another; a source-inspected diff is not a passed test. Before a high-risk merge to an exposed or release boundary, include source review of permission, money, revision fences, publication and crash or retry behavior.

**Ask yourself:** does it pass the [tired-engineer test](#the-tired-engineer-test)? Are trust boundaries and domain interfaces explicit? Is each responsibility in its existing owner, and each fact owned once? Do comments keep the why? Do important negative cases have an owner? What did you remove, and what did the gate's magnitude report show for the files you changed?

**Escalation.** If a prescribed approach produces a large, deeply nested, mixed-responsibility module, do not split it cosmetically or call it healthy because it compiles. Stop with the file, function, size and a proposed semantic seam; the tech lead decides.

## Source-health diagnostics

Numeric hot spots trigger review, not automatic refactoring. The [size report](../project/PROJECT.md#commands) shows net growth per package, and the [dependency rules](../project/PROJECT.md#commands) check dependency direction ([repository structure](../../REPOSITORY-STRUCTURE.md)); a green dependency check does not establish internal modularity. Review integrated hot spots periodically during heavy construction and before an epic merges to `main` ([repository maintenance](../references/repository-maintenance.md)). Record confirmed findings with source revision and owner in a scoped design proposal or issue; there is no automatic refactor queue.
