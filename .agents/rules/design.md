# Design practice | requirements analysis, design and design review

**Owns:** requirements analysis, increments, design proposals, prototypes, the gate before planning and the independent design review, for rigor levels 2 and 3 in the [process model](../../WORKFLOW.md#rigor-levels). **Does not own:** who decides ([decision rights](decision-rights.md)), severity ([review policy](review-policy.md)), test scheduling ([verification](verification.md)), or branches and merges ([Git lifecycle](git-lifecycle.md)).

Routine work under settled requirements and architecture needs none of this beyond citing the requirement it serves.

## Requirements analysis comes first

**The requirement set is the reference point, not the existing implementation** ([requirement sets](documentation.md#requirement-sets)). When current code is the starting point, every existing mechanism quietly acquires a reason to stay. When the requirements are, every mechanism must earn its place. Work in this order, at the depth the risk needs:

1. **Read the current requirement sets** of the affected boundaries: product, system and component. The affected boundaries include every unit the change consumes and every consumer of an interface it changes.
2. **State the target requirement set:** what is added, changed and removed, and what is explicitly out of scope, each at its strength.
3. **Settle consequential ambiguities** with their owner before designing on top of them.
4. **Allocate each responsibility to its owning unit** and have the allocation independently reviewed ([responsibility allocation](architecture-boundaries.md#responsibility-allocation--before-anything-is-specified)). The target requirement set is written into the owners this step chooses, never into the unit the request arrived through by default.
5. **Design the simplest sufficient mechanism for the target set,** starting from the [standard solution](#start-from-the-standard-solution) and the credible alternatives. Inherited machinery is not a constraint.
6. **Compare it with the existing implementation:** what already meets the target, what is missing, what contradicts it and what no longer needs to exist.
7. **Plan the transition:** retain, remove, modify and add. Preserve data, external contracts, permissions, financial integrity and any compatibility the move itself needs.
8. **Baseline the accepted requirements** in their maintained specifications before the work is Ready. A requirement that exists only in a design proposal blocks construction.
9. **Build, verify and review** completeness and necessity independently.
10. **Reconcile status and evidence after construction.** That record describes what was built and proved; it does not establish the requirement.

Steps 2 to 5 iterate ([Twin Peaks](../../WORKFLOW.md#the-lifecycle)): sketching a design is how a vague requirement becomes precise, and a design can show that a requirement is infeasible or costs more than it is worth. Iterate until both are stable, then baseline. Discovery may read source, consumers and operational evidence; it must keep required intent, implemented behavior and demonstrated qualification apart. What is forbidden is deriving the target from inherited mechanisms: do not promote existing behavior into a requirement because it exists, and do not drop a real requirement, or an intended capability that nothing uses yet, so that its implementation can go. Clean-slate thinking is not permission to delete source or data.

| Work                                   | Starting point                                                                           |
| -------------------------------------- | ---------------------------------------------------------------------------------------- |
| New feature                            | Its requirements and how they relate to existing sets, before any mechanism              |
| Evolution of an existing subsystem     | The revised requirement set first, then the whole affected mechanism assessed against it |
| Fix under an unchanged requirement     | Cite the requirement and restore conformance; no requirement change, no design proposal  |
| Simplification, requirements unchanged | The same requirement set, used to compare the current and proposed implementations       |

**What every design must do**

1. **One decision owner per mechanism.** One design or ADR owns the decisions about a given mechanism. Adjacent designs must not each decide parts of it; designs that already share one get a single owner at their next touch.
2. **Every mechanism serves a target requirement, and every capability has a consumer.** A mechanism that supports no requirement (including necessary integration, migration, safety and operational obligations) is not built or kept. An increment builds a capability only for a consumer in that same increment or for an intent the owner has expressed. Everything else stays a recorded candidate.
3. **State the final shape and what disappears:** the package and folder tree, responsibilities, state owners and interfaces, and the code, configuration, tests and documents it replaces and deletes. Temporary coexistence follows [code quality](code-quality.md#replacing-and-retiring-code-before-production).
4. **Design across boundaries.** For each dependency, state what this change needs from it and whether it provides that in the right shape. Where it does not, the design changes the dependency (its requirement set, interface and implementation) in the same epic; the consumer does not absorb the gap. For each changed interface, list its consumers from the code, read their requirements and decide per consumer. A dependency's current interface is evidence about what exists, never a constraint on the design.
5. **No design by committee union.** Review and convergence select one coherent design; they never merge adjacent proposals by keeping the union of their capabilities, modes or hosts.

## Start from the standard solution

Before choosing a significant target, establish the simplest mainstream solution, independently of the inherited implementation and of the author's proposal. Apply the [standard-first procedure](architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure): the ordinary framework, SDK or library shape, its native boundaries and the minimal application code, then only the demonstrated gaps that need custom work. A proposal may be internally correct and still unacceptable because it is an unjustified custom system. Compare the credible conventional alternatives against the same complete requirements and workload, and select the simplest that meets all of them.

Within the owner's outcome, designers simplify freely and record what they removed. Changes to protected outcomes follow [simplification authority](decision-rights.md#simplification-authority). Owner intent recorded in a proposal that is not yet approved is still protected.

## Incremental delivery

Deliver significant work as a sequence of **increments**: choose the next one, design it to the depth its risks need, baseline it, build and verify it, then raise capability in a later increment. A target is the next accepted state, not the complete mature architecture of the subsystem. If the requirements are already met, do not manufacture work. Revisions of a design document are not delivered progress.

Three things are independent:

| Dimension              | What it is                                                         | What it is not                                                     |
| ---------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Scope of the increment | How much capability, generality and detail this increment delivers | Permission to weaken code, failure behavior or existing guarantees |
| Rigor level            | How much process is needed to settle its decisions and risks       | A requirement to design the whole future subsystem first           |
| Correctness and safety | Mandatory inside everything the increment implements               | Polish that can wait for a later increment                         |

A deliberately small system can be complete and correct for the capabilities it supports. A small increment never permits low-quality code, missing required failure behavior, authorization defects, unsafe transactions, data corruption, unbounded spending or weakened existing guarantees.

**Define the increment early.** For significant work, record a compact increment boundary in the design proposal, in proportion to the risk:

- the long-term direction and this increment's outcome;
- the target requirement set, with the consumer or owner intent behind each capability;
- the final shape and what disappears, and anything kept beside it (why, who removes it, when);
- the measured current and estimated final size of affected packages (the [size report](../project/PROJECT.md#commands)), and why any growth is needed compared with a smaller direct alternative;
- how construction splits into independent mechanisms that can be built in parallel;
- the decisions and evidence required before implementation;
- falsifiable acceptance criteria;
- worthwhile candidates for a later increment.

Recommend the smallest coherent increment that delivers useful functionality, a useful foundation or the resolution of a consequential problem. Do not slice so small that an atomic correctness boundary breaks. Narrowing or deferring a capability the owner intends needs owner approval; until then keep the broader requirement unchanged and visible.

**Stop when the increment is sufficient.** Move to planning when the increment is coherent, its decisions are settled, indispensable evidence exists, acceptance is defined and the required reviews and approvals are done. Do not keep refining because a more sophisticated architecture is possible, a later capability might be useful, an abstraction could be generalized, Medium or Low findings remain, or the wider subsystem is not mature. Further design work must answer a consequential open question inside the increment. Prefer an implementation result or one discriminating experiment over another round of analysis.

**Reviewers judge the selected increment** and the integration boundaries it affects, not an imagined final system. They separate (1) defects and missing indispensable evidence in the increment, (2) unsafe integration with existing consumers, authority or guarantees, (3) intentional exclusions that are safely enforced, (4) worthwhile future functionality and (5) ordinary Medium and Low findings. Only unresolved Critical and High findings in scope block ([severity](review-policy.md#finding-severity-and-blocking)). A missing future capability is not a defect; a capability with neither a consumer in the increment nor owner intent is a finding against the design. Out of scope never excuses a violated existing guarantee, an unsafe partial state or ambiguous authority: unsupported paths are absent, disabled or refused.

**Parallel increments and their interfaces.** Prefer independently useful increments across subsystems in parallel. A foundation may merge to `main` before its consumers exist when its scope is coherent, its required verification passes, existing guarantees hold and unqualified paths are absent, disabled or fail closed.

- **Own the interface, not the neighbor.** Identify the single owner of shared meaning (identity, authority, data, effect, lifecycle, failure), the accepted contract, its actual consumers and the assumptions your increment relies on. When a counterpart is not yet accepted and not needed for the outcome, record the provisional offer and exclude the integration safely.
- **Severity is not coordination urgency.** Mechanical drift (names, paths, exports, mappings) is ordinary integration work. Semantic drift (identity, persisted representation, lifecycle, authorization, transaction meaning) needs early, targeted coordination; hold only the affected scope. Critical or High conflicts (unsafe authority, durable integrity, security, financial custody, concurrency) stop the affected work.
- **Successors adapt.** A sufficient predecessor finishes without waiting for successors to perfect it; successors consume accepted contracts and own their adaptations, including authorized edits to predecessor source. Record known imperfections and compatibility gaps with their receiving owner.
- **Holding a predecessor back is exceptional.** Whoever proposes it names the shared contract or defect, the evidence, the consequence, the affected scope and the latest safe decision point, and compares fixing now with adapting later.
- **Test doubles are not integration.** A contract-faithful, test-only counterpart may verify an independent component. It enforces the component's invariants, never replaces permission with allow-all, and never certifies an unbuilt counterpart. Keep synthetic authority and data out of production composition.

**Record deferred work where it will be found:** deferred capabilities, open future decisions, known limitations and Medium or Low findings go into the owning technical specification or package README under [durable engineering knowledge](../project/PROJECT.md#places), each with why it matters, rough priority and what would reactivate it. The design proposal may point there but is never the only record. Do not open issues for every idea.

**Close the increment.** After baseline approval: plan the epic, build in parallel, merge each issue, pass the increment's acceptance, reconcile documentation, status and evidence, and close the epic, and the proposal if it was an issue of its own and is still open. Record compactly which assumptions were confirmed or disproved, which limitations became material and what the next useful increment could be. A later increment starts a new proposal that links this one.

## Architecturally significant design

Explore, prototype, review, then implement. The objective is the simplest comprehensible system that meets the increment's real requirements.

### Workload and capacity

Design for the credible production use of the capability, not today's fixtures, local hardware or initial audience. Do not assume hyperscale either. Prefer ordinary mechanisms, a modest initial deployment and an economical scaling path. A proof of concept may use small data; label its evidence level and do not infer production capacity from it.

1. **Derive a workload envelope** before selecting a mechanism whose fit depends on load, data volume or resource cost: ordinary use, heavy credible use and adverse but plausible combinations (a hot tenant, bursts, skew, concurrency, retries, recovery backlog, long retention). Quantify only the dimensions that could change the decision. Where a business budget decides, propose a defensible target and explain the trade-off to the owner.
2. **Compare the strongest conventional candidates** on the same requirements and workload across the resources that matter (CPU, memory, I/O, latency, contention, data growth, backup and restore, external calls, operating burden). Use native, maintained mechanisms first; establish bounds, saturation behavior, backpressure and a growth route. Never silently reduce product scope, retention or guarantees to fit a candidate.
3. **Measure when it could change the selection,** with representative data and adverse cases against the strongest baseline. Distinguish measured results, derived estimates, assumptions and NOT RUN. If indispensable evidence is unavailable, name the smallest discriminating experiment and hold the affected selection; never lower the target to fit the test environment.
4. **Record** the assumptions, trade-offs, evidence, limits and scaling route in the design proposal. Show the owner the material gains and regressions against the incumbent before baseline approval.

**(B) A limit is judged as one unit among many.** Every pool, queue, cap, rate and process count is such a limit. Alone, its number says nothing.

- **Three numbers, never one:** what one unit carries, how many units run (their floor and their ceiling), and how long it takes to add one. What the system carries is the first times the second. State a limit with the other two, and against the [design load](../project/PROJECT.md#places) of its kind of work.
- **Design each process as one of many.** It keeps nothing in memory that another process needs. A count that holds only within one process says so in its requirement. Grow by adding units; enlarging one is for the parts that cannot be multiplied, and is a decision.
- **Budget what all units share:** connections to a store, a lock, a provider's quota. Add up what every unit takes at the largest number of units, with old and new versions side by side, and keep the sum below the ceiling of the shared part. More units make a shared part fuller, not larger.
- **A burst meets only the units that run.** Size the floor and the spare room for the time that adding a unit takes, and say what is refused or waits beyond it. A removed unit finishes or hands on its work, and the people it served come back spread over time.
- **Record it where it is compared.** A new or changed limit is a `Limit:` statement in the Bounds of its unit, and a row of the project's [capacity register](../project/PROJECT.md#places) in the same change.
- **A claimed capacity names its proof:** the run that anybody can repeat, its workload and what it does not cover. A test that a limit refuses the next request proves the limit, not that the load before it is carried. Without a run, write "set" or "estimate", never "carries".

### Design for change

Reason beyond the first consumer. Derive a few discriminating "what if" scenarios from product direction, adjacent consumers, operational needs and likely technology change, and separate facts, credible hypotheses and speculation. Trace the consequential ones through owners, contracts, persisted representations, authority, transactions, dependencies, tests and migration. Find the stable invariants and the independent reasons for change ([change-oriented architecture](../knowledge/architecture-decision-space.md#change-oriented-design-and-solid) is a diagnostic, not a pattern quota). Select the least costly architecture that keeps valuable, evidenced options open. Do not build a framework, configuration surface, speculative schema or unused abstraction for a hypothetical future; worry instead about a hard-to-reverse contract that hardcodes a credible coming variation. If no seam is justified, say why the later change is cheap.

### External research

For significant framework, platform, protocol, library, practice, product or UX decisions, research before selecting: upstream documentation, tagged source, release artifacts, standards, maintained real implementations, comparable products and established interaction and accessibility conventions. Evidence must decide the recommendation, not decorate a choice already made. Record each source (URL, version or date, finding, implication, caveat). A citation is not proof that our system behaves that way. Research cannot silently replace owner intent.

### Design approach

| Approach     | When and how                                                                                                                                                                                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Replacement  | The internals are fundamentally misaligned, disposable or untrusted. Name the excluded subtree; work from requirements, adjacent contracts and environment instead. Do not copy its structure, algorithms or tests. Reopen excluded internals only with owner permission. |
| Evolutionary | Proven behavior, data, compatibility or sound architecture warrants preservation. Set the target first; keep justified implementation.                                                                                                                                    |
| Focused fix  | An existing contract settles a narrow defect. Routine route.                                                                                                                                                                                                              |

Choose the approach at kickoff and revise it with evidence.

### The design proposal and prototypes

A significant design has one design proposal: a GitHub issue, often the epic itself, whose text is the short current design, kept current-state under [documentation](documentation.md). Reviews are its comments; prototypes, long research and a design too long for an issue stay on a branch `spike/<slug>` that it links by commit ([artifacts](../../WORKFLOW.md#artifacts)). Consolidate or split genuinely distinct problems instead of accumulating amendments.

When a consequential decision depends on uncertain behavior of an SDK, database, infrastructure or runtime, build a **prototype** of the actual pinned mechanism, including representative adverse behavior, before elaborating the design. Fixtures do not prove vendor behavior. A prototype answers a named question and is labelled illustrative, executable or observed; it lives in the proposal or an isolated sandbox, never as a shadow production subsystem. Keep a compact decision log: question, alternatives, discriminating observation, decision, remaining uncertainty, with revision, command and actual result. Prefer tests that could disprove the favored approach. Distinguish a failed experiment from an unavailable one. For experiments only the owner can run, batch them with expected results, bounds and stop conditions.

### Gate before planning

Architecturally significant work needs all of these before it is broken down into issues:

1. a coherent increment with its target requirement set, a reviewed [allocation table](architecture-boundaries.md#responsibility-allocation--before-anything-is-specified), real alternatives, a requirement behind each mechanism, the final shape and what disappears;
2. prototypes where behavior was uncertain, and settled interface, lifecycle, security, state and failure contracts, with a feasible verification plan;
3. an integration and cutover map: consumers, compatibility, authority, retained, replaced and retired state, rollback or refusal;
4. a passed [self-review](#self-review) and an [independent design review](#independent-design-review) of the exact candidate;
5. baseline approval: the owner's yes to the design and to the requirement changes it names, presented with a [decision briefing](../references/decision-briefing.md) that includes the before and after repository structure.

The first issues of the breakdown then write the accepted requirements into the product, system and component specifications and record the ADRs. Nothing that builds on a statement starts before it is on `main` ([feature requests](../references/feature-requests.md#the-breakdown)).

Narrow authorized experiments may come first. A dependency on another issue is not a design blocker. Proportion never leaves a consequential architecture decision to the developer or skips verification an established guarantee requires.

### Verification design

Before review, select the actual tools, environments, fixtures, identities, isolation, entrypoints, fault injection, timeouts, cleanup and evidence the verification will use, and test consequential feasibility with small experiments. Distinguish verification through the public path from adapted or injected tests; never weaken production protections for testing.

Record a compact **verification matrix**: requirement statement (its ID once written) → normal and negative case → test level and environment → required result → the point where it is required (issue merge, main checkpoint, dependent release, or final acceptance and exposure) → owner. Essential safety, functional and compatibility verification passes at its point before exposure and acceptance. Moving a check to its planned point does not downgrade it; deferring past the increment's final point needs explicit owner risk acceptance, a follow-up owner and a visible NOT RUN. Retirement of old code and tests follows the [retirement table](verification.md#retiring-code-and-its-tests).

### Self-review

Required for architecturally significant work; evolutionary work gets a proportionate skeptical check. Once the increment is coherent and prototypes exist, the designer becomes a skeptical examiner. Build the strongest objections: a simpler or no-change alternative, and a counterexample that would invalidate the core premise. Check requirements coverage, the necessity of each mechanism and capability, economics, interfaces and authority, dependencies, concurrency, security and data integrity, failure, migration and rollback, resource use and maintainability. Walk normal, adverse and future-change scenarios. Sketch the simpler conventional architecture and challenge each custom mechanism against it. Prefer removing a mechanism or narrowing an unnecessary requirement over adding another safety layer.

Record the candidate revision and scope, ranked objections, evidence and limits, the disposition of each, revisions made and remaining decisive questions. A self-review passes when no Critical or High finding remains in scope. When blocking findings recur in the same mechanism, question its premise and scope before another correction pass.

### Independent design review

**Required for architecturally significant work,** after self-review and before baseline approval or planning of that scope; not required for routine or evolutionary work that keeps the accepted architecture and authority model. This is a technical review in the IEEE 1028 sense, by a reviewer who did not author the candidate; another persona in the designer's conversation is not independent. A later increment is a new scope and does not reopen an accepted earlier one.

**Submission.** Self-review passed, a coherent target, the integration map and a feasible verification matrix. Commit the exact text under review to the `spike/<slug>` branch, also when the design is the text of an issue, so that the verdict names something fixed. Freeze that candidate SHA, the baseline revision, branch, path and exact scope, and pause edits to that scope. Give a neutral prompt without expected answers. A review the owner asks for early is advisory and approves nothing.

**Review.**

1. Read the current rules on the integration branch, and verify repository, baseline, branch and candidate. Missing critical access evidence-gates the affected scope.
2. Answer the design column of [what every review checks](review-policy.md#what-every-review-checks). Establish the conventional solution from independent evidence before reading the author's rationale. Check one decision owner per mechanism and a consumer or owner intent for each capability. Derive your own future-change scenarios. Distinguish established defects, plausible risks and unknowns. Be demanding and fair: no invented objections, no rewards for volume. Seek every discoverable material concern in one pass.
3. Deliver a verdict bound to the candidate SHA, baseline, scope, role and date, with evidence, limits, stable finding IDs with severity, closure criteria for blocking findings, and one of the [review verdicts](review-policy.md#verdicts). Keep deferred advice apart from blocking corrections.
4. **Record it.** The verdict is a comment on the issue of the proposal and names the reviewed commit. A read-only reviewer delivers the text, and the integrator posts it unchanged. A complete verdict that is not posted yet is not an incomplete review. Never attach a verdict to later edits or lose review history. The reviewer does not redesign, merge, mutate live systems, spend or select work.
5. Report what is done: analysis, verdict delivered, verdict recorded. Baseline approval is still the owner's and nothing is selected. Give every substantive deferred finding an owner and disposition.

**Correction.** The designer fixes every known Critical and High finding in one coordinated pass, in the owning sections, with evidence or a reasoned rebuttal. Revisit the conventional solution before adding machinery. Replace the incorrect text in place; no response appendix. Medium and Low findings stay deferred.

**Re-review** is by impact, preferably by the same reviewer ([review identity](review-policy.md#review-identity-and-evidence-reuse)): the former blocking findings and their fixes, changed contracts and assumptions, affected dependencies and regressions from the corrections. A full re-review only when the architecture changed materially or earlier evidence is invalid. A further pass needs a remaining material risk.

Neutral prompt:

> You are the independent design reviewer. Review repository <repo>, baseline <SHA>, branch <branch>, candidate <SHA>, design proposal <path>, scope <scope>. Read the current rules on the integration branch and follow the independent design review procedure in `.agents/rules/design.md`, including finding severity and re-review by impact. First challenge the purpose and direction, then ask credible "what if" questions and trace future change through responsibilities, contracts, data and dependencies. Check that each mechanism has one decision owner and each capability a consumer or owner intent. Do not demand speculative future functionality. Deliver a complete verdict bound to that candidate SHA and record it if you have write access. Do not redesign or implement.

### From design to epic

After approval, the tech lead turns the increment into issues ([feature requests](../references/feature-requests.md#the-breakdown)) and [subtasks](../references/planning.md#subtasks). Parallelism comes from independent mechanisms, never from splitting one mechanism by file. Do not split atomic safety boundaries or move unresolved decisions into construction. Freeze shared contracts and release each issue when it is ready. Direct work, delegated issues or a mix are all legitimate; choose by access, cohesion, risk and total rework.

The epic's plan records the order in which its issues land on `main`, each as one [pull request](pull-requests.md#splitting-larger-work), and their dependency graph. An epic whose steps cannot each leave `main` working gets an [epic branch](git-lifecycle.md#branches), with the owner's agreement.

Infrastructure is delivered as a reproducible repository lifecycle: provisioning, repeated ensure, upgrade, workload verification and acceptance from a fresh clone or cold cluster. Manual actions are diagnostics or authorized maintenance, never hidden setup. Never infer that something is disposable.

## Running a design investigation

A direct request to redesign something authorizes scoped, non-destructive research, prototypes and writes to an isolated design proposal; it does not authorize implementation, baseline changes, live mutation, destruction or paid calls. Verify repository, baseline, scope, exclusions and any existing proposal first.

At kickoff, name the outcome, authority, assumptions, highest-risk unknowns, evidence methods and next review, and start the substantive investigation in the same turn. At the first substantive checkpoint, create or resume the design branch and record the findings, source anchors, provisional decisions and evidence limits. Continue without asking again; stop for a consequential owner choice, an experiment only the owner can run, an access blocker, or completion. Do not approve the design yourself.

| Area                    | Questions                                                                                                            | Prototypes and discriminating experiments                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Infrastructure          | Native vs glue, identity, topology, persistence, secrets, ownership, permission, timeout, recovery                   | Pinned artifacts, actual render and inventory, read-only discovery, isolated install, reuse and failure, cold-cluster verification |
| Packages and libraries  | Domain boundaries, exports, dependency direction, type and runtime imports, state and effect ownership, errors       | Proposed tree, manifest and export map, consumers, dependency graph, compile and import negatives                                  |
| Distributed and backend | Composition root, auth and transport, command and query, transactions, retries and idempotency, shutdown             | Request sequences, schema and transaction prototype, concurrent requests, crash, replay and denial                                 |
| Frontend                | User journey, information hierarchy, state authority, routing, rendering and hydration, accessibility, visual design | Prototypes, browser screenshots, keyboard, mobile and long-content trials, loading, error and race checks                          |
| Data                    | Identity, invariants, cardinality, query workload, concurrency, retention, migration                                 | Example data, DDL, EXPLAIN, constraints, concurrent transactions, migration and rollback                                           |
| Cross-cutting           | Compatibility, interfaces, consumer transition, independent integration slices                                       | Consumer and old-to-new maps, vertical slice, migration rehearsal, regression and negative tests                                   |

Use the relevant areas, not all six. The [engineering knowledge](../knowledge/README.md) packs and task-scoped skills are lenses, not authority over product intent or permissions.

| Good                                                                            | Bad                                                                                 |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A coherent frontend data and state target, audited consumers, bounded migration | Random hook extraction, a query library and a CSS rewrite without a selected target |
| A native mechanism that meets the actual invariant                              | Custom infrastructure glue without demonstrated need                                |
| One decision owner builds the single terminal its consumer needs                | Six adjacent designs converge on the union of their terminals and hosts             |
| A named workload, experiment and remaining evidence limits                      | "Production-grade" or "optimized" without falsifiable evidence                      |
| A bounded increment with full guarantees on what it supports                    | Waiting until every future capability and hypothetical consumer is designed         |

Reject an implementation plan for significant work that lacks, where the absence is Critical or High: a target requirement set, real source owners and evidence, a real alternative for each material decision, a target → gap → change → verification trace, preserved invariants, what disappears, or a feasible migration with stop conditions. The [plan review](review-policy.md#plan-review) applies this to delegated work.

Repository text alone cannot ensure compliance. Independent review, owner approval and evidence do.
