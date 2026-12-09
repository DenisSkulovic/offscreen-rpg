# Code craftsmanship | reviewable, strongly typed and safe implementation

**Applies whenever executable code, public types, schemas, services, queries or tests are created or materially edited.** This is the canonical code-quality rule for planners, implementation coordinators and implementation workers. [AGENTS.md](../../AGENTS.md) is the short entry; [documentation](documentation.md), [work authority](work-authority.md) and [verification](verification.md) retain their respective product, permission and proof boundaries. A prettier diff, passing compiler, or green tests alone are **not** a readability or security review.

**Where code may live, what apps may contain and how packages are shaped is owned by [architecture boundaries](architecture-boundaries.md); load it first.** This file covers how code is written once placement is lawful.

**Stack conventions** (load the one matching the code you touch, not all): [web](stack-web.md) for Next.js, React, UI packages, styling, client state and forms; [data](stack-data.md) for PostgreSQL, Drizzle, migrations and Redis; [server](stack-server.md) for Nest, HTTP, authorization, async, SDKs, Temporal, configuration and observability.

## The tired-engineer test (owner direction 2026-12-08)

> Can a tired mid-level or even junior engineer who does not know this codebase understand what the code is doing and what the names mean? Or do they have to squint, mumble a few swear words and ask their AI agent to explain it in simple words?

**(B) Everything you write or materially change passes this test before you hand it off:** names, functions, files, folders, types, tests, comments, error and log messages, READMEs, and the prose of designs and Change packets. The reader knows the language and can look up a framework. They have not read our designs, rules, work packets or chat history.

**How to apply it.** Reread your own diff as that reader, top to bottom:

1. **Names alone:** reading only the folder, file and function names, can they guess what each one does and where to look next? A guess that is wrong is worse than no guess.
2. **One pass:** can they follow the normal path and the failure path without opening a design document or holding five files in their head?
3. **Say it aloud:** explain the code to them in one or two plain sentences. If those words are clearer than the names in the code, put those words in the code.
4. **Safe change:** could they fix a small bug here without silently breaking a rule they could not see?

Any "no" means the work is not finished. Fix it with, in order: a better name, a more direct shape (fewer layers, hops and invented concepts), then a short comment that says why. A comment, README or glossary does not rescue a confusing name or structure that you can still change.

**Examples.** Each row is a pattern to recognize, not a banned-word list.

| Makes the reader squint                                                               | Reads at once                                                        | Why                                  |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------ |
| `processData(payload)`, `handle(ctx)`                                                 | `chargeForScene(sceneUsage)`                                         | Says what happens to what.           |
| `resolveCurrentDisposition(op)`                                                       | `getRefundStatus(payment)`                                           | Everyday words for an everyday idea. |
| `authority`, `fence`, `projection` used alone                                         | `canEditStory`, `expectedRevision`, `storyListRow`                   | Name the actual thing.               |
| `flag`, `ok`, `status2`                                                               | `isPublished`, `hasEnoughBalance`                                    | A boolean reads as a question.       |
| `timeout`, `amount`, `hash`                                                           | `timeoutMs`, `amountCents`, `draftContentHash`                       | Unit, and which one.                 |
| `story-play-orchestration-facade.ts`                                                  | `start-scene.ts`                                                     | A file is named for what is inside.  |
| A function whose only job is `return false` to record that one concept is not another | One comment at the place that makes the decision, or a negative test | A rule is not a fake operation.      |
| `a ? b ? c : d : e`                                                                   | Guard clauses with early returns                                     | Read top to bottom.                  |
| Handler → coordinator → manager → executor, each forwarding                           | Handler calls the operation                                          | Every hop is a file to open.         |

```ts
// Squint: what is checked, what do the booleans mean, what does null mean?
const r = await check(u, s, true, false);
if (!r) return null;

// Reads at once.
const story = await findStoryForOwner(userId, storyId);
if (!story) return { kind: 'not-found' };
```

**Not what the test asks for.** It is not "dumb it down" and not "short files". Established framework, SQL, security and money terms (`transaction`, `idempotency key`, `optimistic lock`) are expected: the junior can look them up, which they cannot do for a word we invented. Some problems are hard; then the test asks that the difficulty be visible and explained where it happens, not buried. Long descriptive names are fine. Never remove a guarantee, check or required behavior to make code read easier.

**Existing code.** Apply the test to what you write and to the functions and names you materially change; no unrelated rewrite or repo-wide rename. If nearby code in your scope fails it, fix it when the fix is local and safe, otherwise name it in your handoff. Renaming a persisted or published name (table, column, API field, workflow or activity type, event, environment variable, package export) is a contract change: raise it, do not slip it in.

## Convention tiers

Every convention in this file and the stack files is marked with a tier, so agents neither ignore an invariant nor treat a default as law.

| Tier                             | Meaning                                                                                                              | Deviation                                                                                                                                                               |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **B — binding invariant**        | Protects correctness, security, data, money, a public boundary or an [architecture law](architecture-boundaries.md). | Not by local choice. A violation is a finding at the severity its consequence earns ([review policy](review-policy.md#finding-severity-and-blocking)); laws are High.   |
| **D — selected project default** | The mainstream choice this repository has made so code looks the same everywhere.                                    | Allowed with a one-sentence reason in the Design, Change or PR (a measured need, a framework constraint, a ratified design). An unexplained deviation is a Low finding. |
| **A — advisory pattern**         | Good practice and examples.                                                                                          | Use judgment; not a finding by itself.                                                                                                                                  |

Unmarked guidance is advisory. A ratified Design's specific contract wins over a D/A convention; a conflict with a B convention is reported, not silently resolved.

## TypeScript conventions

- **(D) Files and folders:** `kebab-case` (`story-list.tsx`, `create-story.ts`), framework-mandated names excepted (`page.tsx`, `route.ts`, `*.module.ts`). One main export per file is common but not required; group small cohesive functions.
- **(D) Identifiers:** `PascalCase` for types, interfaces, classes and React components; `camelCase` for functions, variables and object members; `SCREAMING_SNAKE` only for module-level deeply-immutable constants and env names. No `I`/`T` prefixes on types (generics may be `T`, `TItem`). Acronyms as words: `userId`, `httpUrl`, `ApiClient`. Booleans read as predicates (`isPublished`, `hasAccess`). Zod: `storySchema` beside `type Story = z.infer<typeof storySchema>`.
- **(D) Exports:** named exports. Default exports only where a framework requires them (Next.js route files, config files). No `export *` from a package entrypoint.
- **(D) Modules over classes:** plain functions and modules by default; classes where a framework expects them (Nest providers/controllers, `Error` subclasses) or for an object with real lifecycle state. No static-only classes.
- **(D) Unions over `enum`:** string-literal unions or `as const` objects plus a derived type; no TypeScript `enum`/`namespace` (non-erasable syntax). `switch` over a union ends with an exhaustiveness check (`const unreachable: never = value`).
- **(B) Errors:** throw `Error` instances (or subclasses with a `name` and, when wrapping, `{ cause }`), never strings or plain objects. Catch variables are `unknown`. Expected business outcomes (refused, conflict, not found, limit reached) are returned as discriminated results; unexpected failures throw. Do not swallow an error to return `null`/`[]`; do not catch-log-rethrow at every layer — log once where it is handled.
- **(D) Absence:** `undefined` for optional values in TypeScript; `null` where the data model or JSON contract uses it (SQL `NULL`, API fields). Do not use both for the same field.
- **(D) Time and money:** `Date` inside code, ISO-8601 UTC strings across JSON boundaries; integer minor units or `string`/decimal for money and exact quantities, never `number` arithmetic on currency.
- **(D) Imports:** `import type` for type-only imports (lint-enforced); package names, never relative paths across packages ([law 7](architecture-boundaries.md#the-prime-laws)).
- Async, SDK and timeout rules: [stack server](stack-server.md#async-typescript-and-external-sdks). Style reference: [Google TypeScript Style Guide](https://google.github.io/styleguide/tsguide.html) where this file is silent.

## Dependencies

- **(D)** Prefer the platform (Node, Web APIs, framework), then one established, maintained, typed library per job, then a small local function. Check maintenance, license, security record, bundle/runtime cost and whether it is already in the lockfile before adding. One library per job across the repository (Zod for validation, Pino for logging, Drizzle for SQL, `redis` for Redis); a second one for the same job needs a stated reason.
- **(D)** Dependencies are declared in the package that imports them and pinned to exact versions; shared identical pins may use native pnpm `catalog:` references to exact versions in `pnpm-workspace.yaml`. Preserve distinct intentional pins and peer contracts. Catalog migration requires full and pruned frozen-install equivalence; literal pins remain valid if that proof is unavailable. Do not add a dependency to replace a few readable lines.
- **(B)** No vendor `dist` patching unless the standard-first procedure's exception path is followed ([law step 4](architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure)).

## Design and human readability

The [tired-engineer test](#the-tired-engineer-test-owner-direction-2026-12-08) is the bar; these are the habits that meet it. Prefer ordinary idiomatic code that anyone who knows the selected language, framework and libraries recognizes. Readability is not a count of functions, classes or files; minimize incidental concepts and navigation. Use native types, calls, configuration, lifecycle and errors directly where they fit. Thin adapters may enforce real application invariants or compose native mechanisms; do not hide SDKs behind generic wrappers solely for symmetry, future flexibility or mocking. If source inspection shows a material architectural shortfall, return it to the planner under the [architecture laws](architecture-boundaries.md); do not silently implement a custom framework or weaken a guarantee to avoid one.

1. **One responsibility at a useful granularity.** Keep **orchestration** (I/O ordering, authorization, transaction boundaries, retries) separate from **computation** (pure validation, mapping, sizing, AST metrics) when their invariants differ. Keep persistence/transactions, model/provider wiring and policy checks in their existing owners. Avoid both thousand-line mixed-responsibility loops **and** gratuitous one-line helper/file proliferation. Reuse existing package ownership. Don't split a transaction, lock/fence or error mapping solely to shorten a function.
2. **Names communicate domain meaning in plain language.** (D) In reasoning, designs, documentation, comments and identifiers, use the simplest accurate words. Explain actors, actions, data and outcomes before introducing architecture terminology. Prefer recognizable product, language and framework vocabulary; introduce a new term only for a distinction that existing words cannot express clearly. Name a function after what it does, a file after what it contains and a package after what it owns. Prefer `expectedRevision`, `selectedRootHash`, `authorizedTools`, `reserveWriterStep` over `data`, `state`, `tmp`, `doThing`. Short local names are fine when their scope and meaning are obvious. A field called `hash` must say _which_ hash when several exist. Preserve precise security, database, financial and distributed-execution terminology where it carries a necessary guarantee. A conceptual distinction alone does not justify a new abstraction, interface, module or package: choose the smallest structure that improves comprehension and change, under the [architecture laws](architecture-boundaries.md#the-prime-laws). Review unnecessary vocabulary alongside unnecessary code and abstractions. No mechanical word bans or naming bureaucracy.
3. **Readable control flow.** Prefer early guard clauses, named predicates and finite domain-state switches. Avoid nested ternaries, deeply nested anonymous callbacks, single-line complex branches and repeated structural casts. Split around **semantic phases**, not arbitrary line count. Repeated deep nesting or functions beyond roughly 60–100 substantive lines are a **review trigger**, not an automatic error: identify why the logic belongs together or extract a coherent helper with explicit inputs/outputs.
4. **Comments explain intent/invariants, not syntax.** For a non-obvious operation, describe the authority boundary, ordering requirement, retry/idempotency invariant, security consequence or reason an apparently simpler alternative is wrong. Use short JSDoc for exported complex API contracts and non-obvious side effects. No mandated comment on every function, decorative banners or line-by-line English translations of TypeScript. A meaningful comment must remain true when the implementation changes.
5. **Reviewable diffs.** Do not rewrite unrelated code for style. Format changed files with repository Prettier before handoff; preserve existing 2-space/space-indentation convention and avoid blanket tab-width changes. Favor visual structure via whitespace, headings at _semantic_ boundaries, and small named helpers. No formatter suppression just to keep generated layout.

## Preproduction replacement and legacy retirement

The [binding root rule](../../AGENTS.md#current-state-editing-and-preproduction-replacement-owner-direction-2026-12-06) applies to source, configuration, tests and tooling. This project has no production compatibility obligation by default. Change the actual implementation or replace and remove it; do not accumulate `legacy`, `v2`, deprecated aliases, dual dispatch, old flags, parallel helpers, compatibility exports, dead tests or dependencies merely to keep the previous solution nearby. Versioned persisted contracts and independently useful algorithms are not legacy merely because they are old. Confirm actual consumers and incoming assignments; remove obsolete implementation and update callers, exports, dependency declarations, tests, comments and documentation in the same authorized replacement when safe. Prove the new path and absence of obsolete admission/dispatch where material. Historical source is available in Git.

Where temporary coexistence is genuinely required for a real consumer, data/migration/recovery, verification or concurrent construction, record the exact path/consumer, reason, bounded scope, owner and removal trigger in the existing Change or owning contract. Preserve applicable data and custody; never erase applied migrations, weaken authority, destroy recovery evidence or remove a feature under the label of cleanup. Obtain applicable owner approval for material retained compatibility or a changed guarantee. A possible future rollback, theoretical consumers, prior generated code or avoidance of deletions are not reasons. No new compatibility framework or retention ledger. Close the replacement only when its obsolete paths are gone or the required retention is explicitly justified and owned.

## Scan-first narration for AI-authored algorithms

**Selected human-reader preference (2026-11-23):** A developer arriving cold at an AI-authored orchestration function should be able to **skim its conceptual steps without decoding every expression**. Short, accurate phase narration is welcome even when names are good. This supplements the intent/invariant comment rule above; it does not require comments on every statement.

- At meaningful phase transitions in a nontrivial function, add **one short comment in ordinary language**, optionally numbered when order matters: `// 1. Load the owned story and its current revision.`, `// 2. Reject stale submissions before any write.`, `// 3. Publish the event and preserve the original receipt.`. Prefer domain actions over mechanical narration like `// get data`, `// call API` or `// return result`.
- Separate major algorithm phases with **one blank line**. Group 2–8 related statements under a comment when that makes the function faster to scan. If a phase spans 50+ lines or several independent responsibilities, reconsider a named helper; comments are not an excuse for a monolith.
- **Narrate branching decisions and failure paths:** what happens when a dependency is absent, a lock cannot be acquired, the source root is stale or an attempt times out. Explain why an ordering constraint or irreversible boundary matters. Comments must not promise a result that the code does not ensure.
- **Do not over-comment:** skip obvious expressions, getters, one-liner helpers, mechanical assignments and repetitive boilerplate. Existing short functions need no decorative numbered list. Do not add narration solely to make a file longer; the goal is a navigable algorithm outline.
- **Update the narration in the same diff** when changing control flow, retries, permissions or transaction ordering. A stale algorithm comment is worse than none. Avoid pseudo-code duplicating full contracts or detailed documentation already owned by package READMEs.
- During a bounded implementation task, apply this to **the meaningful functions actually touched**, not a repo-wide comment-only sweep. For future explicit readability work, human scanability is an acceptance criterion alongside tests, typecheck and security.

Example for a long orchestration function:

```ts
// 1. Load the authoritative record and reject a stale revision.
const current = await readOwnedStory(ownerId, storyId);
assertExpectedRevision(current, expectedRevision);

// 2. Prepare the command without touching persistent state.
const command = validateAndPlanAction(current, input);

// 3. Commit exactly once; a retry must preserve the operation ID.
const receipt = await commitCommand(command, operationId);
if (receipt.state === 'held') {
  // Keep the reason visible and do not attempt a second dispatch.
  return receipt;
}

// 4. Return the durable receipt, not a guessed completed scene.
return receipt;
```

**Indentation decision boundary:** the current repository deliberately uses two-space indentation (`.editorconfig`, `.prettierrc.json` default, this rule's existing changed-file format checks). A request for **literal tabs** cannot be correctly implemented by changing an editor Tab key alone while Prettier still writes spaces. Until a formatter/EditorConfig migration is explicitly selected and its impact validated, preserve existing source indentation and avoid whole-repository whitespace churn. Editor visual preferences can be local; do not pretend visual tab width converts stored spaces to tabs.

## Human-ownership refactors: controlled mechanical freedom

A package/module readability Change can prescribe **the destination ownership map, stable public contracts, route/table/command invariants, and evidence**, then allow the implementation worker to perform the routine move, rename and import cleanup and choose small local helpers. A planner does **not** need to dictate every line of mechanical code motion. That freedom does **not** include deciding new package boundaries, SQL transaction behavior, credential/auth semantics, Zod acceptance policy, public API shape, migration contents or budget/retry behavior.

**Readable without becoming a file maze:**

- A human should find the entrypoint from one package README and reach its handler, domain owner and durable effects in roughly two navigation steps. Keep related files together. Prefer **3–6 coherent modules** over 15 disconnected one-function files, but do not obey numerical caps over cohesion.
- Co-locate controllers with their route families, hooks with their feature, and schema tables by lifecycle. No generic `utils.ts`, `service.ts`, `repository.ts` or `types.ts` dumping grounds without a precise domain responsibility.
- A Nest handler should read as **authorize → parse → delegate → map result**; a Next feature as **server boundary → query/command hook → presentational UI**; a SQL operation should expose **who owns the transaction, which rows lock, and its retry/lease/idempotency invariant**. These are role descriptions, not new layers that must be created for every endpoint or query.
- Do not move SQL out of a transaction to satisfy folder aesthetics. Drizzle query builders and explicit SQL are acceptable; repository patterns are useful only if they make real transaction ownership and query scope clearer rather than hiding them.
- Comments explain nonobvious reasons, constraints and ordering, not every line. Update one local README or navigation map with _real file paths_ after reshaping rather than maintaining a second complete code index.

**Refactoring verification policy:** retain existing behavioral, SQL, authorization and replay tests and run the focused affected subset. Do **not** generate new unit tests for every moved private helper or every renamed folder. Prefer 1–3 meaningful high-value contract/route/schema smoke checks when a refactor crosses a boundary, or zero new tests if existing coverage proves the stable behavior. Tests that solely assert obsolete internal file locations may be updated/replaced while preserving their actual behavioral claims. Never discard important tests just because they are inconvenient to maintain. No opportunistic new migrations, public export changes, runtime provider calls or major dependency upgrades in a readability-only Change.

**Task economics:** within a planner-fixed package or subdirectory ownership and write set, the implementation worker may inspect the necessary callers and choose the simplest mechanical move. Preserve exact code behavior and run selected checks; stop for a newly discovered cross-package contract, authority boundary, transaction change, broken test assumption or conflicting concurrent Change. Parent does one coherent package refactor and one final navigation/quality pass rather than launching a helper-per-file swarm.

## TypeScript as a correctness boundary, not a costume

- Base config already enables `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `noImplicitOverride`. Do not weaken these or add `@ts-ignore`, `any`, `!`, unchecked `as` or `eslint-disable` to silence a design problem. When an exception is demonstrably necessary, scope it to the smallest site and explain/test the invariant.
- **Make public/service/transaction boundaries explicit.** Name shared domain inputs/outputs and typed result/error discriminants. Use `type` for unions/compositions and `interface` when object extension is genuinely useful; there is no rule that every shape must be an interface. Infer obvious local and callback types rather than duplicating them.
- **Treat external values as `unknown` until validated:** LLM/provider JSON, tool requests, storage JSON, HTTP bodies, DB JSON blobs and migrated data. Parse at the trust boundary using the existing runtime validators, then pass narrowed typed values inward. A TypeScript assertion does not perform runtime validation.
- **Model states so invalid combinations are hard to construct.** Use discriminated unions or explicit result types for accepted/refused/held/conflict/uncertain outcomes. Preserve exact identifiers, ownership scope, version/root and operation-id relationships; do not turn meaningful domain distinctions into strings and boolean combinations.
- **Keep authority and failure paths visible.** Reads/writes must preserve caller permissions, tenant/story scope, transaction lock/CAS, idempotency, retry behavior and spend/dispatch limits as applicable. A helper whose name sounds like authorization is not proof of authorization. Trace inputs to actual enforcement and negative tests.
- Never import private server/stateful dependencies into a prohibited package. Existing ESLint architectural restrictions stay in force. Prefer existing shared contract owners over duplicate locally invented interfaces.

## Structural-growth review: make code debt observable

**(B) Replacement first; growth last.** The [binding root rule](../../AGENTS.md#replacement-first-engineering-and-strict-growth-control-owner-direction-2026-12-09) applies to all code-bearing work, including tests and operational tooling. Working, coherent and well-typed code can still be spaghetti. Prefer the smallest readable, conventional whole implementation that preserves the required guarantees and credible production capacity. Change existing functions and modules in place when that is the simpler result; remove superseded branches, adapters, flags, exports, dependencies and tests with their callers. Do not optimize for minimal diff, preservation of generated code, speculative extensibility or the agent's ease of editing. Simplicity is a primary acceptance property alongside correctness: passing behavior is a prerequisite, not a quality verdict. Compare the complete before/after control flow and human mental model. Prefer rewriting a cohesive function over repeatedly inserting conditions into it. If the code was clean, keep it clean; if the touched mechanism is already tangled, improve it within the authorized scope instead of reinforcing it.

- **Before edits:** designer, planner or direct implementer inspects the full affected mechanism and callers, records the actual baseline, identifies what is new, replaced, deleted and necessarily retained, and measures current retained lines per affected file and subsystem, estimates additions/removals/net and final retained sizes, and compares current versus intended functions, branches, states, dependencies and forwarding layers. State what simpler implementation was considered and why it was chosen or rejected. Design and planning are incomplete without this analysis, even for an in-place behavior change. For a small fix a brief estimate in the existing assignment suffices. Compare a direct in-place replacement or deletion/native alternative before choosing extra machinery; send unresolved material choices to the planner.
- **During construction:** worker rereads the complete resulting functions/files and measures the actual owned delta at task handoff; the parent independently checks the aggregate result at each existing implementation checkpoint before extending the affected mechanism or joining it. Use `pnpm repo:footprint --base <ref>` and native Git (`git diff --numstat`, actual before/after line counts and final totals, including owned new files). Separate product source, tests/fixtures, infrastructure/tooling, generated files, migration history and prose. Track gross additions, deletions, net growth and absolute before/after retained totals per affected file and coherent subsystem; compare resulting sizes with the budgets below and identify pre-existing versus newly introduced or aggravated breaches. Compare complexity before/after (new branches, states, concepts, interfaces, flags, layers, dependencies and responsibilities); a smaller file is not proof of reduced complexity. distinguish moves from actual retirement. Explain every positive net file/subsystem growth, grouping genuinely shared reasons, with concrete required behavior or guarantee and why a smaller direct implementation is insufficient. Report important retained complexity even when net lines fall. A generic justification such as passing tests, a cohesive new helper or a new feature is insufficient.
- **Before integration or acceptance:** review the actual resulting source and its necessary concepts, branches, states, hops, native composition, failure paths and surviving old code. Compare measured footprint, final size budgets and structural complexity to the baseline, plan and simplest sufficient alternative; do not accept a material complexity increase unless the requirement demonstrably needs it; correct unjustified additions and retire replaced machinery within the authorized scope. Missing required evidence or unjustified retained growth means the affected work is incomplete, not ready to join. Materially disproportionate or accumulated complexity is High when it violates the binding rule or prevents practical safe human maintenance. Numeric growth alone is not a defect if justified; no rigid quota, line compression, moving code to hide growth, unrelated deletions, reduced tests or guarantees. Small local corrections remain within the assigned work; material design decisions return to the planner and owner under existing authority.

**Size budgets (B: assess and justify; D: default targets).** For handwritten production source, target at most 300 physical lines per module and 60 substantive lines per function. Above 300/60 requires an explicit cohesion and necessity assessment; above 500/100 requires a strong, source-specific explanation and consideration of a simpler coherent shape before further growth or acceptance. These are review budgets, not compulsory splitting thresholds: declarative schemas, tightly cohesive SQL/transactions, necessary state machines and framework constraints may warrant exceptions. Report final sizes and all affected exceedances even for net-zero changes; distinguish inherited from newly worsened hotspots. Never split atomic correctness boundaries, compress readable code, or move complexity into decorative helpers to meet a budget. Apply proportionate equivalent scrutiny to tests and tooling, and classify generated files, migrations and lockfiles separately. Existing justified large modules need not be rewritten merely to meet a number. Unjustified material complexity or unexplained budget breaches introduced or worsened by the assignment block its affected acceptance; do not hold unrelated work.

**Cadence:** check each task and existing batch/closure checkpoint, including source-first joins; sample cumulative integrated growth daily during rapid construction and perform focused deeper hotspot reviews every few working days or on abnormal growth and before major Undertaking integration. A series of small additions is not exempt. Use the existing [cleanliness assessment](../references/repository-maintenance.md#recurring-repository-cleanliness-assessment) for trend and hotspot triage. Record only actionable findings in the existing owner records. No new analyzer, exception registry, mandatory report or paid-agent swarm.

## Tests, barrels, and production/test boundaries

- **Name tests for behavior under review**, not packet ids or wave prefixes in the basename (e.g. `redis-connection.test.ts`, not `cache03-strategies.test.ts`). Existing legacy names are debt; new or renamed tests should read like the scenario they prove.
- **(D) Test conventions.** Tests are TypeScript (`*.test.ts(x)`), either colocated or under `test/`. `describe` names the unit or scenario; `it` states the behavior (`it('rejects a stale revision')`). Arrange–act–assert, one behavior per test, no shared mutable state between tests. Vitest is the default runner for new TypeScript tests (already used by `apps/web`); existing `node:test` suites remain valid until a Change migrates them. UI tests follow [Testing Library](https://testing-library.com/docs/guiding-principles/) (query by role/label/text, `user-event`, no implementation details); browser end-to-end tests use [Playwright](https://playwright.dev/docs/best-practices) with user-facing locators and web-first assertions.
- **(B) Test the real boundary.** SQL, transactions, locks and migrations are tested against real PostgreSQL, never a mocked Drizzle client. HTTP is faked at the network boundary (MSW or a local server), not by mocking `fetch` inside the unit. No paid provider calls in automated tests. Every authorization rule has a negative test (other user, missing session).
- **`index.ts` barrels are navigation**, not places to host implementations. Re-export stable surfaces; keep logic in named modules beside the barrel.
- **Review production imports of test helpers.** Static imports or re-exports from `test-stores`, `fixtures`, `test`, `tests`, or `__tests__` paths in production code are a coupling smell; type-only imports may remain when policy allows.

## Verification and handoff: required for affected code, proportionate to risk

**Every implementation T-ID / Change parent** must inspect the changed diff for the rules above. Run focused mechanical checks on changed files when [staged verification](verification.md) assigns them or the tree is expected to pass them. Do not run them as a ritual on a construction task whose gate is source inspection:

```bash
pnpm exec prettier --check <changed.ts> [other-changed-files...]
pnpm exec eslint --config eslint.quality.config.mjs <changed.ts> [other-changed-files...]
# every changed TypeScript file since a base:
git diff --name-only --diff-filter=d <base>... -- '*.ts' '*.tsx' | xargs -r pnpm exec eslint --config eslint.quality.config.mjs
```

Run the affected package's typecheck and focused normal and negative tests at the proof boundary that owns them. Existing code debt in untouched files is not a license to introduce new violations, nor a mandate to retrofit an unrelated subsystem. The repo-wide `pnpm lint:quality` is an **audit**, not currently an all-green merge gate; only claim PASS for a command actually executed and passing. Before an approved high-risk join to an exposed or release boundary, include source and diff review of permission, money, root and fence, publication and crash/retry behavior.

**Parent code-craft review (short, explicit):** (a) do the resulting files and diff pass the [tired-engineer test](#the-tired-engineer-test-owner-direction-2026-12-08), including its phase/state graph? (b) are domain interfaces and runtime trust boundaries explicit? (c) is each responsibility in its existing owner? (d) do meaningful comments preserve _why_? (e) do important negative cases and failure states have an owner at the assigned proof boundary? (f) did lint, format or typecheck actually run? If not, report `NOT RUN`, and distinguish new debt from pre-existing debt. When closing a Change with `--base`, name any **reviewed new hotspots** from `diagnosticsScope.changedFindings` (or the human "Changed/new diagnostics" section) and state whether each warrants extraction, intentional colocation, or follow-up—without threshold gaming or a mandatory helper count.

**Escalation:** If implementing a planner's prescribed algorithm produces a very large, deeply nested mixed-responsibility module, do not cosmetically split it blind or declare it healthy because it compiles. Stop at the next checkpoint with file/function, approximate size, involved responsibilities and a specific proposed semantic seam. The planner decides whether to improve the remaining Change packet or commission a separate bounded refactor. Security/correctness defects are addressed before acceptance; low-risk readability debt can be recorded for targeted follow-up without blocking unrelated work indefinitely.

**No self-approval by prose.** Documentation and comments explain contracts; compiler and linter checks catch mechanical problems when they are run; source review and negative tests establish whether a security or correctness boundary is actually met. Each is necessary in the scope that owns it. None substitutes for the others. A source-inspected construction diff is not a passed test.

## Recurring architecture-health review

During heavy development use the daily trend and focused deeper cadence in [structural-growth review](#structural-growth-review-make-code-debt-observable), and review before Undertaking integration. Compare against actual integrated baselines; the task and batch footprint checks do not require a repository-wide audit at every Change. Use the size listing above and `pnpm lint:deps` with the documented semantics in [repository structure](../../REPOSITORY-STRUCTURE.md). Inspect runtime and type-only imports, actual reverse consumers, public exports, composition roots, validators and transaction boundaries; a green dependency check does not establish internal modularity. Investigate semantic responsibility rather than moving files to satisfy thresholds. Keep developer fixtures out of production authority; explicit outer composition gates default deny. Preserve authorization, expected-root/revision, transaction/outbox, idempotency, provider uncertain-delivery, funding and settlement fences when moving code. Remove compatibility exports only after actual consumers and focused build/negative proof are reconciled. Record confirmed findings with source SHA, owner, proof and disposition in an individually scoped Design or Change; no automatic refactor queue. Historical research: [architecture-health findings](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/agent-practice/CODE-ARCHITECTURE-HEALTH-2026-11.md).

## Source-health diagnostics

Numeric hot spots trigger review, not automatic refactor. Code readability and validation remain required for generated code; typechecking does not establish authorization correctness.
