# Verification | smallest convincing evidence

Neither "no checks by habit" nor "full checks after every edit" is efficient. Choose the **cheapest check that can catch a plausible regression at a useful boundary**.
This file owns staged verification, proof scheduling, the retirement of code and its proof, and truthful evidence. The [design method](target-driven-renewal.md) owns how an evolution is designed, [review policy](review-policy.md) owns severity and [Git lifecycle](git-lifecycle.md) owns integration. Do not create a verification ledger, classification registry, deferral form, lifecycle status or committee for this policy.

## Construction, integration and qualification

**Who runs what.** The implementation agent builds the assigned mechanism and runs the checks its card assigns, which always include `pnpm check:structure` while building and before handoff ([structure gate](code-quality.md#structure-gate)). The acceptance lead and owner run broad builds and suites, infrastructure lifecycle and fault recovery, multi-service, browser and end-to-end exercises, release upgrades and long or costly probes. The planner schedules proof across the evolution: exact target, commands, prerequisites, predicates, deadlines, cleanup and evidence, wherever a check is actually useful. The owner runs the authorized heavy batch and the planner interprets it. The implementation agent runs heavy proof only when it is delegated by name. Do not manufacture behavioral tests, builds, typechecks or lint runs that the card does not assign.

**Build first, check at the end.** The unit of implementation does not have to be the unit of verification. Optimize elapsed time and total cost to an accepted working evolution. The default for planned work is to build everything that can be built in parallel first, then run tests and checks at the end, on an isolated implementation target or, when the checkpoint criteria below hold, on main. Pull a check earlier only for a reason under [checks belong to a proof boundary](#checks-belong-to-a-proof-boundary). The structure gate is the exception: it runs continuously because it is cheap and catches growth while it is still easy to fix.

Overlap is encouraged: a test worker may prepare fixtures against a settled contract while source is built, or run assigned checks against an exact committed snapshot while later source is built in another worktree; review may overlap unrelated construction. Record the tested or reviewed revision, reconcile affected changes and rerun invalidated proof before acceptance. Keep required proof owned, bounded and scheduled. Use separate build outputs, fixtures and resources, or serialize the real collision.

A Design may use many construction Changes and one or several integration and qualification Changes; ten construction Changes and one qualification Change is a valid shape, not a quota. A Change may combine purposes. These purposes are descriptions, not Change kinds, states or roles.

| Purpose       | What it does                                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Construction  | Create the decided source, interfaces, modules, packages, configuration, schemas or other artifacts.                                  |
| Integration   | Connect constructed components and establish coherent compilation, startup and cross-component behavior.                              |
| Qualification | Build or complete maintained verification, run required tests and acceptance scenarios, diagnose failures and repair bounded defects. |

The complete selected evolution must still meet all its functional, safety, compatibility and verification obligations. A standalone Change that targets main or another release target does not get to leave it broken: give it proportionate executable checks for the behavior it changes. Do not manufacture a multi-stage Design for a settled local fix.

## What to build and check first

Prefer speed of design and construction over perfection, without being reckless. Design, plan, build and test in this order:

| Priority           | What it covers                                                                                                                                           | What to do                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Critical**       | The happy path of each promised behavior. Refusing the wrong user. No double charge, lost or corrupted data.                                             | Design, build and test now.                                                                                                       |
| **High**           | Failures that will realistically happen: bad input, stale or duplicate request, retry, a dependency down, a crash and restart where the work is durable. | Design, build and test before final acceptance.                                                                                   |
| **Medium and Low** | Rare edges, unlikely combinations, a second test layer for something already proven.                                                                     | Do not build or test now. Note each in one line under "Known gaps and deferred checks" in the owning package README, and move on. |

When time is short, run Critical first, then High. Critical and High are never dropped to save time.

**A passing suite does not prove the requirement set is complete.** It shows only what its tests assert. Check coverage against the [requirement set](documentation.md#requirement-sets) and report an untested required property as unproved, not met. Prove required behavior, not the shape of a historical implementation.

**Tests are code we maintain.** Write the fewest tests that would fail if the behavior broke. Do not add: the same behavior proven again at another layer; tests of the framework, vendor or compiler; assertions about private helpers, file layout or source text; mocks that only confirm mock calls; near-identical cases that could be one table; harnesses and fixtures larger than what they prove. When you change an area, remove its obsolete and redundant tests under the [retirement table](#retiring-code-and-its-proof). If a change adds more test lines than product lines, say why.

## Retiring code and its proof

Old code and old tests have no authority just because they exist; required guarantees do. When you replace or remove code, decide what happens to each thing the old code or its tests prove:

| What the old code or test proves                             | What to do                                                               |
| ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Behavior that is no longer required                          | Remove the implementation and its tests.                                 |
| A required guarantee the successor already proves adequately | Reuse that proof and delete the duplicate tests.                         |
| A required, indispensable guarantee nobody proves yet        | Transfer the smallest meaningful witness before the affected acceptance. |
| A required guarantee the successor violates                  | Fix it through the right owner before the affected acceptance.           |
| Optional assurance, or an unrelated inherited gap            | Record it and defer with ordinary severity.                              |

- Matching every old test is not a precondition for deletion. Judge by guarantee, not by test count or size.
- Whether a behavior is still required is decided by its requirement set and the owner's protected outcomes ([simplification authority](work-authority.md#simplification-authority)), not by the existence of a test.
- A real missing safety or correctness guarantee blocks the affected acceptance. Removing the only proof of a required guarantee is not cleanup.
- Retire proof machinery whose capability no longer exists, without claiming the removed proof passed and without discarding historical evidence.

## Intentional incomplete source on an isolated design branch

A construction Change may join its Design implementation branch when the subsystem cannot yet compile, exports or wiring are unfinished, startup is not yet possible, a later Change supplies the test harness, behavioral tests are not yet written or run, or a cross-package migration is intentionally incomplete. The structure gate still applies. The planner names the expected source postcondition, the downstream dependencies and the limitations. Incompleteness must be intentional, bounded, recoverable and consistent with the accepted architecture. An intermediate branch is not a release candidate; record its expected failures truthfully.

An intentionally broken tree belongs on its isolated implementation branch, never on main. Never deploy or activate incomplete externally reachable functionality, apply an unsafe migration, use it against protected data, or expose a live financial, provider-spend or authorization path. Never disable, bypass or falsely report main or release checks.

### Frequent main source checkpoints and dependency release

Choose integration cadence and evidence by repository lifecycle, supported behavior and blast radius. During preproduction construction, main is a shared engineering trunk, not production certification. Prefer short-lived Change branches and frequent coherent checkpoints from Design implementation branches, normally within a working day and sooner when a dependent lane waits. This is an aim, never a deadline that overrides correctness. As users, operational data, collaborators and automatic deployment grow, raise integration evidence, compatibility, rollback and release controls; on a production-connected trunk use small increments, inactive or isolated paths and existing release controls.

Four decisions are distinct: source integration, dependency release for a particular consumer, final evolution acceptance and operational exposure. A main source checkpoint requires:

1. a coherent reviewed increment consistent with settled architecture;
2. a passing structure gate and the other indispensable checks for that checkpoint;
3. compatible interfaces, dependency wiring, migration history and supported build and runtime paths;
4. no credible unresolved Critical or High defect or material uncertainty affecting the checkpoint or its consumers;
5. safe containment of all unqualified functionality.

Inspect actual failures and the consequence of being wrong. A red test is not automatically a blocker: a localized fixture, obsolete expectation or nonessential check may stay open if the guarantee and downstream contract have sufficient independent evidence. A failed essential negative, an unexplained material safety, consistency or compatibility failure, or uncertainty that would invalidate dependent construction blocks the affected scope. Never weaken assertions, change accepted behavior to appease tests, or treat a diagnosis as proof.

The planner and coordinator identify the smallest coherent increment and the downstream contracts it releases. Release eligible commissioned consumers as soon as their real prerequisites and integration authority hold; hold only consumers that rely on an uncertain seam. Record exact integrated and tested revisions, PASS/FAIL/NOT RUN, residual findings with their receiving owner, the next corrective action and the final proof boundary in the existing group register. Keep qualification and repairs active alongside successor construction and refresh affected proof against the eventual revision. Final functional, safety, operational and performance proof remains required before final acceptance and exposure. A checkpoint changes scheduling, not scope, guarantees, live permissions or spending authority. [Git lifecycle](git-lifecycle.md#change-level-closure-and-design-integration) owns checkpoint custody.

## Checks belong to a proof boundary

Every construction step runs `pnpm check:structure`; no card is check-free. Beyond that, a construction card's acceptance may be the expected source artifacts, the decided outcome, mechanism ownership and a focused diff inspection, with behavioral proof owned by a later boundary. Readiness depends on settled source, architecture, contract, ownership and downstream proof, not on manufacturing a test for every card.

Assign an earlier executable check when: a consequential downstream decision depends on its result; failure would invalidate substantial parallel construction; the operation touches live, protected, durable or shared resources; a trust, permission, transaction or migration boundary becomes operationally exposed; or the accepted architecture requires proof before the intermediate join. Security-sensitive or stateful source that is isolated and inactive does not need a live integration test right after it is written, provided its essential proof is scheduled before exposure and final acceptance.

Implementation agents use ordinary engineering judgment and fix obvious local mistakes. They do not turn a construction assignment into a subsystem audit, test campaign or debugging expedition: no automatic full package or monorepo tests, no build after every child task, no investigation of failures the card expected from unfinished downstream work, no services or clusters to verify inactive source, no tests the planner assigned to later qualification, no repeated successful checks, no elaborate proof documents for source-only work. Use the bounded escalation path for a material contradiction. The coordinator owns Git, diff review, integration, archival and the truthful receipt.

## Change closure and Design proof

A construction Change may close on a minimal source-join gate: correct branch and worktree ownership, the specified outcome, focused inspection of the diff, the expected source postconditions, a passing structure gate, any other assigned inexpensive check, and an accurate receipt of limitations and downstream proof owners. It does not have to demonstrate the whole functionality it contributes to. Then archive the packet, commit the closure, join the Design implementation branch and retire the clean worktree. Archive before reporting the join. Do not claim tests that were not assigned or not run.

The planner owns the verification strategy for the whole evolution: which source postconditions unlock downstream construction, which seams need early checks, which maintained tests are built early, which checks belong to integration or qualification, and which final claims need heavy, live, owner-run or environment-specific proof. Reuse the Design's acceptance matrix and implementation plan.

An essential proof may sit at the final qualification boundary when nothing earlier depends on it. Do not turn a group-level native suite into an intermediate gate just because a construction card currently holds its test-writing instructions; if moving that work shortens the critical path, reconcile the cards and proof ownership before dispatch or closure. Executing proof later never means silently dropping its required test source: transfer the work explicitly to an authorized receiving boundary. State which proof is essential before the Change join, a main checkpoint or dependent construction, and which before final acceptance or exposure. Scheduled downstream mandatory proof is not optional and needs no risk exception per construction Change. Deferral past the evolution's final boundary needs explicit owner risk acceptance. Never waive a mandatory safety or correctness proof by relabeling it.

Integration and qualification Changes may complete composition, repair ordinary integration defects, establish compilation and startup, create maintained tests and fixtures, run consolidated normal and negative scenarios and affected regression suites, demonstrate failure and recovery behavior, and reconcile documentation and evidence. They have bounded repair authority for ordinary defects; no new committee or packet per defect. A material architectural contradiction, new product decision, authority change or substantial scope expansion returns to the planner. Name entrypoints, source owners, contracts, scenarios, acceptance predicates and stop conditions. Split a substantial qualification into bounded Changes.

## Safety that stays mandatory

Authentication, authorization, privacy, durable-data integrity, transaction correctness, concurrency, idempotency, publication, migration, provider-spend and financial safeguards stay mandatory for the accepted evolution and for any supported behavior that remains exposed. Building first never authorizes a knowingly incorrect implementation, an unsafe live operation, an ignored architectural contradiction or a quality reduction. Never weaken a real safety requirement to save tokens.

A known financial-integrity defect or an unsafe live operation stops the affected work. The absence of an unnecessary intermediate test is not a finding. Missing indispensable final acceptance, unsafe intermediate exposure, an impossible proof route or an unowned verification obligation is. A card with no behavioral test can be Ready when its outcome is settled, its construction gate is sufficient and its behavioral obligations have an explicit downstream owner. Confirm that essential proof has not disappeared between Changes; [readiness review](../references/packet-readiness-review.md) applies that judgment.

## Check cadence when a check is assigned

- **While editing:** IDE TypeScript and Next diagnostics, occasional `git diff --check`, `pnpm check:structure` as you go; keep dev and Vitest watch processes warm when useful. No full lint, type, build or test on every save.
- **Construction close:** source postcondition, focused diff and a green `pnpm check:structure`. Add another inexpensive check only when the card assigns it.
- **Useful local boundary:** one relevant normal case and, where it discriminates, one negative case, plus targeted lint or typecheck of touched files when the tree supports it. Batch small edits into one check.
- **Integration seam:** when Next SSR or auth, mutation receipts, forms or SSE become operationally connected, run one representative filtered build or real provider-free contract test before dependent work relies on it. Do not defer a security or idempotency negative that protects an exposed boundary until after exposure.
- **Qualification:** broad unit, lint, type and build checks and selected real browser or database checks at the planned boundary. Not an inner-loop default.
- Inspect side effects, the actual target and available capacity before executable checks. Ordinary isolated native, browser or database proof is covered by [standing experiment authority](work-authority.md#resource-authority-and-live-operations); exceptional operations still need their permission. A skipped or unassigned check is NOT RUN, never PASS. Source inspection is not a test result.

## Choose by risk at the boundary that owns the proof

| Change                                                                    | Default evidence at its proof boundary                                                                              | Expand only if needed                                                            |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Documentation, rules, skills                                              | Readability and ownership review; check affected links when they changed                                            | `pnpm docs:check` when links or routes moved                                     |
| Construction of source whose behavior is proved later                     | Expected artifacts, decided outcome, ownership, focused diff, green structure gate; name the downstream proof owner | An early check only for a consequential prerequisite or an exposure listed above |
| Standalone fix on main, or a pure function at its own proof boundary      | Focused test and/or targeted typecheck, with a discriminating negative when behavior can fail                       | Adjacent package test if its public contract changed                             |
| Frontend interaction at its proof boundary                                | Targeted typecheck plus a manual visual and interaction check of the changed flow                                   | Browser end-to-end when a user-visible regression has a reliable harness         |
| API or application state transition at its proof boundary                 | Targeted tests including rejection, duplicate or retry, and the persistence boundary                                | Focused integration suite after verifying the test database and build state      |
| Storyteller prompt, context or retrieval                                  | Exact packet or deterministic fixture comparison; keep the baseline                                                 | One carefully authorized live run only when offline evidence cannot answer       |
| Migration, outbox, clock, billing or permission, once exposed or accepted | Deterministic invariant checks and the narrow integration path, including refusal and replay                        | A wider suite when shared state semantics really changed                         |

**No meaningless ceremony.** No whole-monorepo build for a Markdown edit; no formatting of unrelated files. Prefer conventional unit and integration tests, native framework and SDK test utilities, ordinary CI checks and direct disposable-environment or CLI evidence. Before adding a custom proof runner, fixture platform, synthetic protocol or acceptance engine, name the indispensable invariant simpler evidence cannot establish. Do not retest vendor internals; prove our composition, authority, invariants and real SDK failure seams. Adverse transaction, concurrency, security, financial and recovery proof stays mandatory at its boundary. Where a needed focused test is missing, use a small static or invariant inspection and report the evidence gap. Do not rerun the same failing broad suite without a concrete fix.

## Commands and environment

- Structure gate, while building and before handoff: `pnpm check:structure`. After fixing inherited debt, `pnpm check:structure --prune` so the suppression baseline only shrinks. Joins run the target's copy of the gate ([Git lifecycle](git-lifecycle.md#structure-gate-at-the-join)). Per-package growth diagnostic: `pnpm repo:footprint --base <ref>`.
- Formatting of edited files, when useful: `pnpm exec prettier --check <paths>`; fix only owned files with `pnpm exec prettier --write <paths>`.
- Web-only typecheck without a production build: `pnpm --filter @offscreen/web typecheck` (Next `typegen`, incremental `tsc`). Cross-package typecheck: `pnpm exec turbo run typecheck --filter=@offscreen/<package>` (builds workspace dependencies).
- Narrow package tests: `pnpm exec turbo run test --filter=@offscreen/api`; inspect the selected scripts. Compiled-test packages depend on their own `build`, which compiles tests into a cleaned package-owned `build/`; Web, Authn Web, Design System and API Integration tests depend on `^build` only. Do not call `pnpm --filter <pkg> test` for a package whose tests import built `dist`; it does not build first.
- Repository-wide checks at a qualification boundary, not after each construction edit: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
- `pnpm test:db` only after verifying an independently owned, isolated, disposable PostgreSQL admin target, the command scope and safe capacity under standing experiment authority; never a shared or production instance.
- The legacy focus, reset and baseline routes are retired; do not invoke them. Docker startup, browser installs, Story mode and other side-effectful checks are not reflexive verification. Understand prerequisites and side effects first.

Node, pnpm, Docker or Temporal, and Postgres are not interchangeable. Never claim a test is green from an old `dist/` build. A failing unrelated check is a known baseline problem; distinguish it from a failure this change caused and from an intermediate failure the card expected.

## Evidence receipt

A designed system, an actionable packet, implemented source, passing focused tests, live operational evidence, integration acceptance and full certification are different claims. Unrun tests stay unrun. Required acceptance keeps an owner and must pass before the corresponding claim or boundary. A Medium or Low assurance recommendation is not an indefinite prerequisite. Joining individual Changes does not certify the whole system.

Report **what ran**, what passed, failed or was blocked, what did not run, and any actionable defect. For a construction close, name the source postcondition and the boundary that owns the remaining proof, and list what you removed. Style, typechecking, tests, gameplay quality and human acceptance are separate claims. Keep still-relevant findings, limitations and unrun assurance in the durable technical owner or code-adjacent README under [durable engineering knowledge](../../REPOSITORY-STRUCTURE.md#durable-engineering-knowledge), with evidence and the next proof owner; update it when proof lands. End each material slice with outcome, evidence and spending status; recorded historical credit amounts are not a current balance.

A required test that did not run is NOT RUN; name its proof boundary. Never report it as PASS.

Automated tests and CI are **provider-free**. Never take a paid route to satisfy verification. Consult [spending](spending.md) before any provider-facing experiment, including one labeled free; a missing charge is not evidence of free inference.

## How the scenarios resolve

| Case                                                                                                                              | Result                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ten construction Changes join an isolated Design branch with minimal checks; an eleventh completes integration and qualification. | Permitted. Each construction Change passed the structure gate; the eleventh owns the scheduled proof; each receipt states its limitations.                                                         |
| A source-only package Change cannot compile because a later Change supplies the dependency.                                       | May close on the design branch after the source gate. No debugging campaign for the expected failure. Do not call the package tested.                                                              |
| A consequential interface assumption must be verified before five dependent Changes proceed.                                      | The focused prerequisite check stays early.                                                                                                                                                        |
| A financial or authorization component is built while isolated and inactive.                                                      | Permitted. Essential positive and negative proof is assigned before exposure and final acceptance.                                                                                                 |
| A retired function is covered by 3,000 lines of old tests.                                                                        | Apply the [retirement table](#retiring-code-and-its-proof): delete tests for behavior no longer required, reuse the successor's proof, transfer only the indispensable witnesses that are missing. |
| A known financial-integrity defect or unsafe live operation is discovered.                                                        | Stop the affected work.                                                                                                                                                                            |
| A standalone bug fix targets main.                                                                                                | Proportionate executable checks on that Change.                                                                                                                                                    |
| Final qualification finds an ordinary bounded integration defect.                                                                 | The qualification agent repairs it within its stated repair authority.                                                                                                                             |
| A required test has not run.                                                                                                      | The receipt says NOT RUN and names the proof boundary.                                                                                                                                             |
