# Verification | the smallest convincing evidence

**Owns:** specification tests, test levels, verification planning, retirement of code and its tests, and truthful verification records. **Does not own:** how an increment is designed ([design practice](design.md)), severity ([review policy](review-policy.md)), or merges ([Git lifecycle](git-lifecycle.md)).

Neither "no checks by habit" nor "every check after every edit" is efficient. Choose the **cheapest check that can catch a plausible regression at a point where it is useful**. Do not create a separate verification ledger, registry, deferral form or committee.

## Tests are specification

A unit's specification has two parts: its [requirement set](documentation.md#requirement-sets) (with the interface specification it links), which says what must hold, and its **specification tests**, which demonstrate that it holds. The text is the authority. The tests are its executable form, and the code is built until they pass. A test never overrides the text: when they disagree, the test is the defect, or the text is stale and goes to its owner.

| Kind of test            | What it proves                                                    | Rules                                                                                                                                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Specification test**  | One or more statements of a requirement set, named by their IDs   | Its title begins with the IDs it proves ([naming](code-quality.md#tests-barrels-and-productiontest-boundaries)). It goes through the unit's public contract: its exports, HTTP, CLI or the real database boundary, never a private helper. It changes only when one of its statements changes. |
| **Implementation test** | A hard internal algorithm or edge the developer wants to pin down | No ID. Disposable: rewritten or deleted with the code it tests. Never the only verification of a statement.                                                                                                                                                                                    |

**The public surface is specified and tested.** A unit's requirement set states its declared surface, and a **public-surface specification test** proves it against the built unit through its own export map: the exact runtime names each entry exposes (no more, no fewer), and, where shapes matter to consumers, a type-level check compiled by `tsc` (for example `test/public/exports.test.mjs` with `declarations.ts`). Changing the export map or adding or removing an exported name is a requirements change: statement first, then the surface test, then the export. A surface name that is designed but intentionally not exported yet is a `(not built)` statement whose surface test is an expected failure (`todo` in `node:test`, `it.fails` in Vitest) naming it; conformance removes the mark and adds the export. The test is written and skipped, never omitted.

**Code that no specification test exercises is a lead, like a Knip finding.** A mechanism none of the unit's tests reaches either serves a requirement nobody verified (a missing test, written first) or a requirement nobody stated (a missing statement, raised with the owner), or it serves nothing and is removed. Decide which before keeping it. Read the unit's coverage report (`pnpm --filter <package> test` writes `coverage/coverage-final.json`, per file the statements and branches with a zero count, beside `coverage-summary.json`; `pnpm coverage` runs every unit's tests and reports each unit against the [coverage floor](../../docs/system/engineering-environment.md#invariants) of its kind; the package and the packages it depends on are built first) when a unit's requirements are written or renewed and in the built-result review, and treat unexercised lines as findings to classify, not as a number to raise.

**Every statement says how it is verified.** By default, a specification test. A statement verified otherwise carries its method: `(inspection)`, `(analysis)` or `(demonstration)`. A statement with no passing verification is reported as unverified, never as met. A passing suite shows only what its tests assert.

**Order of work** is test-driven, only: requirement, then a specification test that fails against the unchanged code, then the code. The [test-driven development rule](test-driven-development.md) owns the steps, their evidence and worked examples.

**What a specification test asserts:** the observable result its statement names: the returned value, the error and the state left unchanged, rows read back through the unit's contract, the emitted event, the HTTP response. Not mock call counts, internal structure or log text, unless the statement is about them.

**Untraced tests.** When a unit's requirement set is written or renewed, each existing test is mapped to the statements it proves. A test with no statement that is not plainly an implementation test is either evidence of behavior someone relies on (a missing statement, raised with the owner) or noise (deleted).

## Test levels and who runs what

We use the ordinary test levels: **unit**, **integration**, **system (qualification)** and **acceptance**, plus static checks and review. Verification asks whether the implementation meets its specification; validation asks whether it serves its user ([process model](../../WORKFLOW.md#verification-and-validation)). Report both when work serves a user journey.

**What a unit test is.** A **unit test** checks logic, with every other dependency stubbed: no database, network or socket, child process, compiler run, real file system effects, Temporal server or real clock wait. An **integration test** checks our code against a real dependency. The dependency decides the level, not the time: a case that uses a real one is not a unit test however fast it is, so stub the dependency when the case proves logic, and make it an integration test when the dependency is what it proves. Because it only computes, every unit test case ends within 500 ms, hooks included, or its run fails; nothing raises or skips the limit ([config](../../packages/foundation/config/REQUIREMENTS.md#required-behavior)). Integration tests that need nothing beyond the checkout (a process, a compiler, a temporary folder, a loopback server) are the unit's `test:local` script, which `pnpm check` runs; those that need a started service are its `test:integration` script.

**Who runs what.** The developer builds the assigned mechanism and runs the checks its subtask assigns, which always include `pnpm check:structure` while building and before handoff ([structure gate](code-quality.md#structure-gate)). The test lead and owner run broad builds and suites, infrastructure lifecycle and fault recovery, multi-service, browser and end-to-end exercises, release upgrades and long or costly runs. The tech lead plans verification across the increment: exact target, commands, prerequisites, expected results, cleanup and evidence, wherever a check is actually useful. The developer runs heavy verification only when it is delegated by name. Do not run tests, builds, typechecks or lint that the subtask does not assign.

**Specification tests first, broad runs at the end.** The specification tests of the statements a subtask implements are written, and seen to fail, before its production change; the subtask is finished when they pass. The broad runs are batched: full suites, builds, multi-service, browser and database runs happen on the epic branch or, when the checkpoint criteria below hold, on `main`. Pull a broad check earlier only for a reason under [verification points](#verification-points). The structure gate runs continuously because it is cheap and catches growth while it is easy to fix.

Overlap is encouraged: the test lead may write specification tests and fixtures against a settled requirement set while source is built, or run checks against an exact committed snapshot while later source is built elsewhere. Record the tested revision, reconcile affected changes and rerun invalidated checks before acceptance. Use separate build outputs, fixtures and resources, or serialize the real collision.

An epic may contain construction, integration and qualification issues; ten construction issues and one qualification issue is a valid shape, not a quota. One issue may combine purposes:

| Purpose       | What it does                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Construction  | Create the decided source, interfaces, modules, packages, configuration, schemas or other artifacts                             |
| Integration   | Connect constructed components and establish coherent compilation, startup and cross-component behavior                         |
| Qualification | Run the system and acceptance scenarios, add the cross-component tests no single unit owns, diagnose and repair bounded defects |

The whole increment must still meet all its functional, safety, compatibility and verification obligations. A standalone issue that targets `main` does not leave it broken: it gets proportionate executable checks for the behavior it changes.

## What to build and test first

Prefer speed of design and construction over perfection, without being reckless:

| Priority           | What it covers                                                                                                                                          | What to do                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Critical**       | The normal path of each promised behavior. Refusing the wrong user. No double charge, lost or corrupted data                                            | Design, build and test now                                                                                                                |
| **High**           | Failures that will realistically happen: bad input, stale or duplicate request, retry, a dependency down, a crash and restart where the work is durable | Design, build and test before final acceptance                                                                                            |
| **Medium and Low** | Rare edges, unlikely combinations, a second test layer for something already verified                                                                   | Do not specify, build or test now. Note each in one line under "Known gaps and deferred checks" in the owning package README, and move on |

When time is short, run Critical first, then High. Critical and High are never dropped to save time. Priority decides which cases become statements; once a case is a statement, it gets its verification.

**Tests are code we maintain.** Write the fewest tests that would fail if a statement broke. Do not add the same behavior verified again at another level; tests of the framework, vendor or compiler; assertions about private helpers, file layout or source text; mocks that only confirm mock calls; near-identical cases that could be one table; harnesses larger than what they verify. When you change an area, remove its obsolete and redundant tests under the [retirement table](#retiring-code-and-its-tests). If a change adds more test lines than product lines, say why.

## Retiring code and its tests

Old code and old tests have no authority because they exist; required guarantees do. When you replace or remove code, decide for each thing the old code or its tests verify:

| What the old code or test verifies                             | What to do                                                           |
| -------------------------------------------------------------- | -------------------------------------------------------------------- |
| Behavior that is no longer required                            | Remove the implementation and its tests                              |
| A required guarantee the successor already verifies adequately | Reuse that verification and delete the duplicate tests               |
| A required, indispensable guarantee nobody verifies yet        | Transfer the smallest meaningful test before the affected acceptance |
| A required guarantee the successor violates                    | Fix it through the right owner before the affected acceptance        |
| Optional assurance, or an unrelated inherited gap              | Record it and defer with ordinary severity                           |

- Matching every old test is not a precondition for deletion. Judge by guarantee, not by test count or size.
- Whether a behavior is still required is decided by its requirement set and the owner's protected outcomes ([simplification authority](decision-rights.md#simplification-authority)), not by the existence of a test.
- Removing the only verification of a required guarantee is not cleanup.
- Retire test machinery whose capability no longer exists, without claiming the removed tests passed and without discarding historical evidence.

## Incomplete source on an epic branch

A construction issue may merge into its epic branch when the subsystem cannot yet compile, wiring is unfinished, startup is not yet possible, a later issue supplies the test harness, specification tests are written but cannot pass until a later issue lands, or a cross-package migration is intentionally incomplete. The structure gate still applies. The tech lead names the expected source postcondition, the downstream dependents and the limitations. Incompleteness must be intentional, bounded, recoverable and consistent with the accepted architecture. An epic branch is not a release candidate; record its expected failures truthfully.

An intentionally broken tree belongs on its epic branch, never on `main`. Never deploy or activate incomplete externally reachable functionality, apply an unsafe migration, use it against protected data, or expose a live financial, provider-spend or authorization path. Never disable, bypass or falsely report `main` or release checks.

### Main checkpoints and dependent release

Choose integration cadence and evidence by repository lifecycle, supported behavior and blast radius. During preproduction, `main` is a shared engineering trunk, not production certification. Prefer short-lived issue branches and frequent coherent checkpoints from epic branches, normally within a working day and sooner when a dependent waits; this is an aim, never a deadline that overrides correctness. As users, operational data, collaborators and automatic deployment grow, raise integration evidence, compatibility, rollback and release controls.

Four decisions are distinct: source integration, release to a particular dependent, final increment acceptance and operational exposure. A **main checkpoint** requires:

1. a coherent reviewed increment consistent with the settled architecture;
2. a green commit: the local admission checks admitted it;
3. compatible interfaces, dependency wiring, migration history and supported build and runtime paths;
4. no credible unresolved Critical or High defect or material uncertainty affecting the checkpoint or its consumers;
5. safe containment of all unqualified functionality.

A red admission check blocks a checkpoint: `main` takes only [green](../../docs/system/engineering-environment.md#engineering-system) commits, and a red CI run on `main` is fixed forward before anything else lands. A test that is red because its expectation is obsolete is reconciled with its requirement first and then changed; one that tests nothing required is deleted with its reason. A test that cannot yet pass because its statement is not built is an expected failure (`todo`, `it.fails`), not a red test. Never weaken assertions, change accepted behavior to appease tests, or treat a diagnosis as verification.

The tech lead and coordinator identify the smallest coherent increment and the downstream contracts it releases, and release eligible selected dependents as soon as their real prerequisites hold. Record the integrated and tested revisions, PASS/FAIL/NOT RUN, residual findings with their receiving owner and the final verification point in the epic plan. Final functional, safety, operational and performance verification remains required before final acceptance and exposure. A checkpoint changes scheduling, not scope, guarantees, live permissions or spending authority. [Git lifecycle](git-lifecycle.md#epic-integration-to-main) owns checkpoint custody.

## Verification points

Every construction subtask runs `pnpm check:structure`. A construction subtask that implements statements also writes or changes their specification tests first and runs them: they fail before the change and pass after. When they cannot run yet (unfinished wiring on an epic branch, a harness a later issue supplies), they exist, and the point where they must pass is named. A subtask that implements no statement (wiring, moves, composition) needs no new test; its exit is the expected source, a focused diff inspection and its downstream verification owner.

Assign an earlier executable check when a consequential downstream decision depends on its result; when failure would invalidate substantial parallel construction; when the operation touches live, protected, durable or shared resources; when a trust, permission, transaction or migration boundary becomes operationally exposed; or when the accepted architecture requires it before the intermediate merge. Security-sensitive or stateful source that is isolated and inactive does not need a live integration test right after it is written, provided its essential verification is scheduled before exposure and acceptance.

Developers fix obvious local mistakes. They do not turn a construction subtask into a subsystem audit, test sweep or debugging expedition: no automatic full package or monorepo tests, no build after every subtask, no investigation of failures the subtask expected from unfinished downstream work, no services or clusters to verify inactive source, no tests planned for later qualification, no repeated successful checks. The coordinator owns Git, diff review, integration, archiving and the truthful verification record.

## Issue closure and epic verification

A construction issue may close on a minimal merge gate: correct branch and worktree ownership, the specified outcome, focused diff inspection, the expected source postconditions, a passing structure gate, its specification tests passing or their named point, any other assigned inexpensive check, and an accurate record of limitations and downstream verification owners. It does not have to demonstrate the whole functionality it contributes to. Then archive the issue record, commit the closure, merge into the epic branch and retire the clean worktree. Do not claim tests that were not assigned or not run.

The tech lead owns the verification strategy for the increment: which source postconditions unlock downstream construction, which interfaces need early checks, which maintained tests are built early, which checks belong to integration or qualification, and which final claims need heavy, live, owner-run or environment-specific verification. Reuse the design's [verification matrix](design.md#verification-design).

Essential verification may sit at the final qualification point when nothing earlier depends on it. Running it later never means silently dropping its test source: transfer the work explicitly to a receiving issue. State which verification is essential before the issue merge, a main checkpoint or dependent construction, and which before final acceptance or exposure. Deferral past the increment's final point needs explicit owner risk acceptance. Never waive a mandatory safety or correctness check by relabelling it.

Integration and qualification issues may complete composition, repair ordinary integration defects, establish compilation and startup, add cross-component tests and fixtures, run consolidated normal and negative scenarios and affected regression suites, demonstrate failure and recovery, and reconcile documentation and evidence. They have bounded repair authority for ordinary defects. A material architectural contradiction, new product decision, authority change or substantial scope growth goes back to the tech lead. Split a substantial qualification into bounded issues.

## Safety that stays mandatory

Authentication, authorization, privacy, durable-data integrity, transaction correctness, concurrency, idempotency, publication, migration, provider-spend and financial safeguards stay mandatory for the accepted increment and for any supported behavior that remains exposed. Building first never authorizes a knowingly incorrect implementation, an unsafe live operation, an ignored architectural contradiction or a quality reduction.

A known financial-integrity defect or an unsafe live operation stops the affected work. The absence of an unnecessary intermediate test is not a finding; missing indispensable acceptance, unsafe intermediate exposure, an impossible verification route or an unowned verification obligation is. A subtask that implements no statement can be Ready without a test of its own when its outcome is settled, its construction gate is sufficient and its behavioral obligations have an explicit downstream owner.

## Check cadence when a check is assigned

Every check costs the owner real time ([engineering conduct](../../AGENTS.md#engineering-conduct)). Each level runs only what the change can break, and the cache skips what did not change:

- **While editing (atomic):** IDE TypeScript and Next diagnostics; the one test file or the one unit's tests the edit touches (`node --test <file>`, `pnpm exec vitest run <file>`, `pnpm exec turbo run test --filter=<unit>`); keep dev and Vitest watch processes warm when useful. No repository-wide lint, typecheck, build or test while constructing. A database or durable suite is no exception: compile it once, run the one affected file (add `--test-name-pattern` for one case), and run the whole suite once, before handoff. Send a run's output to a file and search the file instead of running again; wait for a background run to report instead of polling it with sleeps.
- **Construction close:** source postcondition, focused diff, its specification tests (failed before, pass after, or their named point) and a green `pnpm check:structure`, plus any other inexpensive check the subtask assigns.
- **Useful local point:** one relevant normal case and, where it discriminates, one negative case, plus targeted lint or typecheck of touched files. Batch small edits into one check.
- **Integration interface:** when Next SSR or auth, mutation receipts, forms or SSE become operationally connected, run one representative filtered build or real provider-free contract test before dependent work relies on it. Do not defer a security or idempotency negative that protects an exposed boundary until after exposure.
- **Handoff:** `git push` runs the pre-push hook, the local admission checks: the structure gate; every unit's build, typecheck, lint and test from the shared cache, so only what changed runs; formatting of the changed files; the dependency rules; the documentation checks; and coverage. Do not run them by hand as well.
- **Merge:** the locked join's push to `main` runs the same hook on the merged commit and admits it. CI then runs every job on `main` as detection, unwaited; a full uncached local run is for a cache defect, not for confidence.
- **Qualification:** broad unit, lint, type and build checks and selected real browser or database checks at the planned point. Not an inner-loop default.
- Inspect side effects, the actual target and available capacity before executable checks. Ordinary isolated native, browser or database checks are covered by [standing experiment authority](decision-rights.md#resource-authority-and-live-operations). A skipped or unassigned check is NOT RUN, never PASS. Source inspection is not a test result.

## Default evidence by kind of change

| Change                                                                    | Default evidence at its verification point                                                                                 | Expand only if needed                                                                  |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Documentation, rules, skills                                              | Readability and ownership review; affected links when they changed                                                         | `pnpm docs:check` when links or routes moved                                           |
| Construction against statements                                           | Their specification tests, failing before and passing after, or the named point where they must pass; green structure gate | An early broad check only for a consequential prerequisite or an exposure listed above |
| Defect fix                                                                | First a specification test that fails for the defect, then the fix; a discriminating negative when behavior can fail       | Adjacent package test if its public contract changed                                   |
| Frontend interaction                                                      | Targeted typecheck plus a manual visual and interaction check of the changed flow                                          | Browser end-to-end when a user-visible regression has a reliable harness               |
| API or application state transition                                       | Targeted tests including rejection, duplicate or retry, and the persistence boundary                                       | Focused integration suite after verifying the test database and build state            |
| Storyteller prompt, context or retrieval                                  | Exact model request or deterministic fixture comparison; keep the baseline                                                 | One carefully authorized live run only when offline evidence cannot answer             |
| Migration, outbox, clock, billing or permission, once exposed or accepted | Deterministic invariant checks and the narrow integration path, including refusal and replay                               | A wider suite when shared state semantics really changed                               |

**No meaningless ceremony.** No whole-monorepo build for a Markdown edit; no formatting of unrelated files. Prefer conventional unit and integration tests, native framework and SDK test utilities, ordinary CI and direct disposable-environment or CLI evidence. Before adding a custom test runner, fixture platform, synthetic protocol or acceptance engine, name the indispensable invariant simpler evidence cannot establish. Do not retest vendor internals; test our composition, authority, invariants and real SDK failure paths. Do not rerun the same failing broad suite without a concrete fix.

## Commands and environment

- Structure gate, while building and before handoff: `pnpm check:structure` ([structure gate](code-quality.md#structure-gate)). Per-package growth: `pnpm repo:footprint --base <ref>`.
- Formatting of edited files, when useful: `pnpm exec prettier --check <paths>`; fix only owned files with `pnpm exec prettier --write <paths>`.
- Web-only typecheck without a production build: `pnpm --filter @offscreen/web typecheck` (Next `typegen`, incremental `tsc`). Cross-package typecheck: `pnpm exec turbo run typecheck --filter=@offscreen/<package>` (builds workspace dependencies).
- Narrow package tests: `pnpm exec turbo run test --filter=@offscreen/api`; inspect the selected scripts. Compiled-test packages depend on their own `build`, which compiles tests into a cleaned package-owned `build/`; some packages' tests depend on `^build` only, as `turbo.json` declares. Do not call `pnpm --filter <pkg> test` for a package whose tests import built `dist`; it does not build first.
- Repository-wide checks (`pnpm check`, `pnpm format:check`, `pnpm lint:deps`) only when assigned or when diagnosing what CI reports; the pre-push hook and CI already run the affected part.
- `pnpm test:db` only after verifying an independently owned, isolated, disposable PostgreSQL admin target, the command scope and safe capacity under standing experiment authority; never a shared or production instance.
- Docker startup, browser installs, Story mode and other side-effectful checks are not reflexive verification. Understand prerequisites and side effects first.

Node, pnpm, Docker or Temporal, and Postgres are not interchangeable. Never claim a test is green from an old `dist/` build. Distinguish a known baseline failure, a failure this change caused and an intermediate failure the subtask expected.

## Verification records

A designed system, an actionable plan, implemented source, passing focused tests, live operational evidence, integration acceptance and full certification are different claims. Unrun tests stay unrun. Required acceptance keeps an owner and must pass before the corresponding claim. A Medium or Low assurance recommendation is not an indefinite prerequisite. Merging individual issues does not certify the whole system.

Report **what ran**, what passed, failed or was blocked, what did not run, and any actionable defect. For a construction close, name the specification tests by statement ID with their before and after results, the source postcondition and the point that owns the remaining verification, and list what you removed. Style, typechecking, tests, story quality and human acceptance are separate claims. Keep still-relevant findings, limitations and unrun assurance in the owning technical specification or package README under [durable engineering knowledge](../../REPOSITORY-STRUCTURE.md#durable-engineering-knowledge), with evidence and the next verification owner; update it when the verification lands. End each material piece of work with outcome, evidence and spending status; recorded historical credit amounts are not a current balance.

A required test that did not run is NOT RUN, with its verification point named. Never report it as PASS.

Automated tests and CI are **provider-free**. Never take a paid route to satisfy verification. Consult [spending](spending.md) before any provider-facing experiment, including one labelled free; a missing charge is not evidence of free inference.
