# Verification | the smallest convincing evidence

**Owns:** specification tests, test levels, verification planning, retirement of code and its tests, and truthful verification records. **Does not own:** how an increment is designed ([design practice](design.md)), severity ([review policy](review-policy.md)), or merges ([Git lifecycle](git-lifecycle.md)).

Choose the **cheapest check that can catch a plausible regression, at a point where it is useful**. No separate verification ledger, registry, deferral form or committee.

## Tests are specification

A unit's specification is its [requirement set](documentation.md#requirement-sets), with the interface specification it links, and its **specification tests**, the executable form of that text. A test never overrides the text: when they disagree, the test is the defect, or the text is stale and goes to its owner.

- **A specification test** proves statements, and its title begins with their IDs ([naming](code-quality.md#tests-barrels-and-productiontest-boundaries)). It goes through the unit's public contract (exports, HTTP, CLI, the real database boundary), never a private helper, and changes only when one of its statements changes.
- **An implementation test** pins down a hard internal algorithm or edge. It has no ID, and it goes when the algorithm does. It is for what a reader could get wrong inside one file, not for behavior that a person, an operator or another unit relies on: that is a statement, which is written first. No statement is written only so that a test can cite it ([cases](testing.md#cases)).
- **A [unit spec beside its file](testing.md#where-a-test-file-sits)** may call what that file exports to the rest of its package, when an integration case proves that the package's public operation uses it. What a file does not export stays off limits.
- **Assert the observable result the statement names:** the returned value, the error and the state left unchanged, rows read back through the contract, the emitted event, the HTTP response. Not mock call counts, internal structure or log text, unless the statement is about them.
- **The public surface is specified and tested** against the built unit through its own export map: exactly the runtime names of each entry and, where shapes matter to consumers, a type-level check compiled by `tsc` (`test/public/exports.test.ts` with `declarations.ts`). Changing the export map or an exported name is a requirements change: statement, surface test, export. A designed name not exported yet is a `(not built)` statement with an expected failure (`it.fails`) that names it, never a missing test.
- **Code that no specification test exercises is a lead,** unless it is the hard algorithm of an implementation test. It serves a requirement nobody verified (write the test first), one nobody stated (raise it with the owner), or nothing (remove it); decide before keeping it. Read its coverage (`pnpm test:unit --filter=<package>` writes `coverage/coverage-final.json`, with the counts of each file; `pnpm coverage` compares every unit with its [floor](../../docs/system/engineering-environment.md#invariants)) when a requirement set is written or renewed and in the built-result review: unexercised lines are findings to classify, not a number to raise. An existing test without a statement is treated the same way: a statement to raise, an implementation test, or noise to delete.
- **Every statement says how it is verified:** by a specification test, or by `(inspection)`, `(analysis)` or `(demonstration)`. Without passing verification it is unverified, never met. A passing suite shows only what it asserts.
- **Order of work** is test-driven, only ([rule](test-driven-development.md)).

## Test levels and who runs what

The levels are **unit**, **integration**, **system (qualification)** and **acceptance**, plus static checks and review; which kind a case must be is in [testing](testing.md). When work serves a user journey, report verification and [validation](../../WORKFLOW.md#verification-and-validation) both.

- **The developer** runs what the subtask assigns, always with the [structure gate](../project/PROJECT.md#commands) while building and before handoff ([structure gate](code-quality.md#structure-gate)). No other test, build, typecheck or lint; heavy runs only when delegated by name.
- **The test lead and owner** run broad builds and suites, infrastructure and recovery, multi-service, browser and end-to-end exercises, release upgrades and costly runs.
- **The tech lead** plans verification for the increment from the design's [matrix](design.md#verification-design): target, commands, prerequisites, expected results, cleanup and evidence; which postconditions unlock later construction, which interfaces need early checks, which tests are built early, which checks wait for integration or qualification, and which final claims need a heavy, live or owner-run one.
- **The coordinator** owns Git, diff review, integration and the truthful record.

**Broad runs come at the end,** batched on the epic branch or on `main` under the [checkpoint](#main-checkpoints-and-dependent-release) criteria, and earlier only for a reason under [verification points](#verification-points). The test lead may write tests against a settled requirement set, or check an exact committed snapshot, while source is built elsewhere: record the tested revision, rerun before acceptance what later changes invalidate, and keep outputs, fixtures and resources apart or serialize the collision.

Construction, integration and qualification may be separate issues of an epic or one. The increment as a whole meets all its functional, safety, compatibility and verification obligations, and an issue that targets `main` alone leaves it working and brings proportionate executable checks for the behavior it changes.

## What to build and test first

Prefer speed of design and construction over perfection, without being reckless:

| Priority           | What it covers                                                                                                                                          | What to do                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Critical**       | The normal path of each promised behavior. Refusing the wrong user. No double charge, lost or corrupted data                                            | Design, build and test now                                                                                                                |
| **High**           | Failures that will realistically happen: bad input, stale or duplicate request, retry, a dependency down, a crash and restart where the work is durable | Design, build and test before final acceptance                                                                                            |
| **Medium and Low** | Rare edges, unlikely combinations, a second test layer for something already verified                                                                   | Do not specify, build or test now. Note each in one line under "Known gaps and deferred checks" in the owning package README, and move on |

Short of time, run Critical first, then High; neither is ever dropped to save time. Priority decides which cases become statements; once a case is a statement, it gets its verification.

**Tests are code we maintain.** Write the fewest that would fail if a statement broke. Not: the same behavior again at another level; tests of the framework, vendor or compiler; assertions about private helpers, file layout or source text; mocks that only confirm mock calls; near-identical cases that could be one table; harnesses larger than what they verify. When you change an area, remove its obsolete and redundant tests. If a change adds more test lines than product lines, say why.

**Prefer what exists:** conventional unit and integration tests, the test utilities of the framework and SDK, ordinary CI, direct evidence from a disposable environment or a command line. Before a custom runner, fixture platform, synthetic protocol or acceptance engine, name the indispensable invariant that simpler evidence cannot establish. Test our composition, authority, invariants and real SDK failure paths, not the vendor's internals.

## Retiring code and its tests

Old code and old tests have no authority because they exist; required guarantees do. When you replace or remove code, decide for each thing the old code or its tests verify:

| What the old code or test verifies                             | What to do                                                           |
| -------------------------------------------------------------- | -------------------------------------------------------------------- |
| Behavior that is no longer required                            | Remove the implementation and its tests                              |
| A required guarantee the successor already verifies adequately | Reuse that verification and delete the duplicate tests               |
| A required, indispensable guarantee nobody verifies yet        | Transfer the smallest meaningful test before the affected acceptance |
| A required guarantee the successor violates                    | Fix it through the right owner before the affected acceptance        |
| Optional assurance, or an unrelated inherited gap              | Record it and defer with ordinary severity                           |

- Judge by guarantee, not by the number or size of tests. Matching every old test is no precondition for deletion, and removing the only verification of a required guarantee is no cleanup.
- Whether a behavior is still required is decided by its requirement set and the owner's protected outcomes ([simplification authority](decision-rights.md#simplification-authority)), not by the existence of a test.
- Retire test machinery whose capability is gone, without claiming that the removed tests passed and without discarding historical evidence.

## Verification points

- **Every construction subtask** runs the structure gate. One that implements statements shows their tests failing before and passing after; when they cannot run yet, they exist and the point where they must pass is named. One that implements none (wiring, moves, composition) needs no new test: its exit is the expected source, a look at the diff and a named owner of later verification.
- **An earlier check is assigned when** a consequential decision depends on it; a failure would invalidate much parallel work; live, protected, durable or shared resources are touched; a trust, permission, transaction or migration boundary becomes exposed; or the architecture requires it before the merge. Sensitive source that is isolated and inactive can wait, if its essential verification is scheduled before exposure and acceptance.
- **Developers fix obvious local mistakes** and do not turn a subtask into an audit or a debugging expedition: no investigation of expected failures, no services or clusters for inactive source, no tests planned for later, no repeated successful checks.
- **A construction issue closes on** the right branch and worktree, the specified outcome, a look at the diff, the structure gate, its specification tests or their named point, other cheap checks assigned, and a true record of limitations and later owners. It need not demonstrate the whole functionality it contributes to.
- **Essential verification may wait** for the final qualification when nothing earlier depends on it. Its tests are handed to a named issue, never silently dropped. State what is essential before the merge, before a checkpoint or dependent work, and before acceptance or exposure. Deferral past the increment's last point needs the owner's explicit acceptance of the risk, and relabelling never waives a mandatory safety or correctness check.
- **Integration and qualification issues** may complete composition, repair ordinary defects within bounds, add cross-component tests, run normal, negative and recovery scenarios, and reconcile documents and evidence. An architectural contradiction, a new product decision, a change of authority or substantial growth goes back to the tech lead. Split a substantial qualification into bounded issues.

## Incomplete source on an epic branch

Only an [epic branch](git-lifecycle.md#branches) may take an issue that does not yet compile, start or pass its specification tests, or that leaves a migration across packages incomplete. The incompleteness is intentional, bounded, recoverable and consistent with the architecture; the tech lead names the expected postcondition, dependents and limitations, expected failures are recorded truthfully, and the structure gate still applies.

A broken tree never belongs on `main`, and an epic branch is no release candidate. Never deploy or activate incomplete functionality that can be reached from outside, apply an unsafe migration, use it against protected data, or expose a live financial, provider-spend or authorization path. Never disable, bypass or falsely report the checks of `main` or a release.

### Main checkpoints and dependent release

Choose cadence and evidence by the repository's lifecycle, supported behavior and blast radius. In preproduction `main` is a shared trunk, not a production certificate: prefer short-lived branches and frequent coherent checkpoints, normally within a working day, never at the cost of correctness. As users, data, collaborators and automatic deployment grow, raise evidence, compatibility, rollback and release controls. A **main checkpoint** requires:

1. a coherent reviewed increment consistent with the settled architecture;
2. a [green](../../docs/system/engineering-environment.md#engineering-system) commit;
3. compatible interfaces, dependency wiring, migration history and supported build and runtime paths;
4. no credible unresolved Critical or High defect or material uncertainty affecting it or its consumers;
5. safe containment of all unqualified functionality.

- **A red check, local or in CI, blocks a checkpoint,** and a red CI run on `main` is an [emergency](git-lifecycle.md#when-main-is-red). A red test with an obsolete expectation is first reconciled with its requirement; one that tests nothing required is deleted with its reason; one whose statement is not built is an expected failure (`todo`, `it.fails`). Never weaken an assertion, change accepted behavior to appease a test, or treat a diagnosis as verification.
- **The tech lead and coordinator release early what others wait for:** the smallest coherent increment, to selected dependents, as soon as their real prerequisites hold. The epic plan records integrated and tested revisions, PASS, FAIL and NOT RUN, remaining findings with their owner, and the final verification point.
- **A checkpoint changes scheduling,** not scope, guarantees, live permissions or spending authority. It is not final acceptance or exposure, which still need their verification. [Git lifecycle](git-lifecycle.md#epic-integration-to-main) owns its custody.

## Safety that stays mandatory

Authentication, authorization, privacy, durable-data integrity, transaction correctness, concurrency, idempotency, publication, migration, provider-spend and financial safeguards stay mandatory for the accepted increment and for supported behavior that remains exposed. Building first never authorizes a knowingly incorrect implementation, an unsafe live operation, an ignored architectural contradiction or a reduction of quality. A known financial-integrity defect or unsafe live operation stops the affected work.

A missing unnecessary intermediate test is no finding. Missing indispensable acceptance, unsafe exposure, an impossible verification route and an obligation without an owner are.

## Check cadence when a check is assigned

Every check costs the owner real time ([engineering conduct](../../AGENTS.md#engineering-conduct)). Each level runs only what the change can break, and the cache skips what did not change:

- **While editing:** editor diagnostics, and the one test file or the one unit's tests the edit touches ([how](../../docs/guides/testing.md)). Nothing repository-wide. Of an integration suite the one affected file, and the unit's whole suite once, before handoff. Send a run's output to a file and search that instead of running again; wait for a background run to report instead of polling it.
- **Useful local point:** one relevant normal case and, where it discriminates, one negative case, plus lint or typecheck of the touched files. Batch small edits into one check.
- **Integration interface:** when Next SSR or auth, mutation receipts, forms or SSE become connected, one representative filtered build or real provider-free contract test before dependent work relies on it. A security or idempotency negative that protects an exposed boundary is not deferred until after exposure.
- **First push of a branch:** run once by hand, before it, what most often turned a first push red. Later pushes need none of this.
  - the structure gate
  - the unit tests of every unit the change reaches, and those of the root ([command](../project/PROJECT.md#commands))
  - for a change of infrastructure, a metric or the scripted writer, the one integration file under `infra/` that covers it
- **Handoff:** `git push` runs the [quick checks](../project/PROJECT.md#commands), and CI the rest on the pull request. Beyond the first push, run neither by hand as well.
- **Merge:** [CI](../project/PROJECT.md#commands) runs on the [pull request](git-lifecycle.md#pull-request-to-main), and the owner merges it when it is green. Go on with other work meanwhile. A full uncached local run is for a cache defect, not for confidence.
- **Qualification:** broad checks and selected real browser or database checks, at the planned point only.

Inspect side effects, the actual target and free capacity before you run anything; ordinary isolated native, browser or database checks are covered by [standing experiment authority](decision-rights.md#resource-authority-and-live-operations). Do not run a failing broad suite again without a concrete fix.

## Default evidence by kind of change

| Change                                                                    | Default evidence at its verification point                                                                           | Expand only if needed                                                           |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Documentation, rules, skills                                              | Readability and ownership review; affected links when they changed                                                   | the [document check](../project/PROJECT.md#commands) when links or routes moved |
| Construction against statements                                           | Their specification tests, failing before and passing after, or their named point; green structure gate              | An early broad check only for a consequential prerequisite or an exposure       |
| Defect fix                                                                | First a specification test that fails for the defect, then the fix; a discriminating negative when behavior can fail | Adjacent package test if its public contract changed                            |
| Frontend interaction                                                      | Targeted typecheck plus a manual visual and interaction check of the changed flow                                    | Browser end-to-end when a user-visible regression has a reliable harness        |
| API or application state transition                                       | Targeted tests including rejection, duplicate or retry, and the persistence boundary                                 | Focused integration suite after verifying the test database and build state     |
| Storyteller prompt, context or retrieval                                  | Exact model request or deterministic fixture comparison; keep the baseline                                           | One carefully authorized live run only when offline evidence cannot answer      |
| Migration, outbox, clock, billing or permission, once exposed or accepted | Deterministic invariant checks and the narrow integration path, including refusal and replay                         | A wider suite when shared state semantics really changed                        |

## Commands and environment

[Test your changes](../../docs/guides/testing.md) has the commands for tests. Beyond it:

- **Growth of each package:** the [size report](../project/PROJECT.md#commands).
- **Formatting:** `pnpm exec prettier --check <paths>`; `--write` only on files you own.
- **Typecheck:** `pnpm --filter @offscreen/web typecheck` for Web alone; `pnpm exec turbo run typecheck --filter=@offscreen/<package>` builds what it depends on.
- **Unit tests:** `pnpm test:unit --filter=@offscreen/<package>`, not `pnpm --filter <pkg> test:unit` where tests import built `dist`: that does not build first.
- **Repository-wide checks** (`pnpm check`, `pnpm format:check`, the [dependency rules](../project/PROJECT.md#commands)) only when assigned or to diagnose what CI reports.
- **`pnpm test:integration`** only against the services it starts itself, those of `scripts/test-services.sh start`, or a PostgreSQL admin target verified to be isolated and disposable; never a shared or production instance. `pnpm test:e2e` brings its own services and needs only Docker.
- Starting Docker, installing a browser and Story mode are no reflexive verification: know their prerequisites and side effects first.

Never call a test green from an old `dist/`. Tell apart a known baseline failure, one this change caused, and one the subtask expected.

## Verification records

A designed system, an actionable plan, implemented source, passing focused tests, live operational evidence, integration acceptance and full certification are different claims, and so are style, typechecking, tests, story quality and human acceptance. Merging issues does not certify the whole system.

- **Report** what ran, what passed, failed or was blocked, what did not run, and any actionable defect. For a construction close: the specification tests by statement ID with their results before and after, the source postcondition, who owns the remaining verification, and what you removed.
- **A check that was skipped, not assigned or did not run is NOT RUN,** never PASS; a required one names its verification point and owner, and passes before the claim that needs it. Reading source is no test result. A Medium or Low recommendation is no indefinite prerequisite.
- **Findings, limitations and unrun assurance that still matter** go where [durable engineering knowledge](../../REPOSITORY-STRUCTURE.md#durable-engineering-knowledge) says, with their evidence and next owner, and are updated when the verification lands.
- **End each material piece of work** with outcome, evidence and spending status; historical credit amounts are no current balance.

Automated tests and CI are **provider-free**. Never take a paid route to satisfy verification. Read [spending](../project/spending.md) before any experiment that faces a provider, also one labelled free: a missing charge is no evidence of free inference.
