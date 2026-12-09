# Design method | requirements first, then evolution

**Applies to:** material architecture, infrastructure, domain redesign and portfolio-quality renewal, at the depth chosen in [review policy](review-policy.md#investigation-depth). It is not a mandatory Design, formal defense or committee for focused work under settled contracts, or for evolutionary work whose accepted architecture still determines the solution. [Work authority](work-authority.md) owns who decides; [review policy](review-policy.md) owns severity and review; [verification](verification.md) owns proof scheduling; [Git lifecycle](git-lifecycle.md) owns branches and joins.

## Governing rule

**The requirement set is the reference point, not the existing implementation** ([requirement sets](documentation.md#requirement-sets)). When the current code is the starting point, every existing mechanism quietly acquires a reason to stay. When the requirements are, every mechanism must earn its place. Reason in this order, at the depth the work needs:

1. **Read the current requirement sets** of the affected boundaries: product, technical and package.
2. **State the target requirement set:** what is added, changed and removed, and what is explicitly out of scope, each at its strength.
3. **Settle consequential requirement ambiguities** with their owner before designing on top of them.
4. **Design the simplest sufficient mechanism for the target set.** Start from the [professional baseline](#start-from-the-professional-baseline) and the credible alternatives. Inherited machinery is not a constraint.
5. **Compare it with the existing implementation:** what already meets the target, what is missing, what contradicts it and what no longer needs to exist.
6. **Plan the transition:** retain, remove, modify and add. Preserve data, external contracts, permissions, financial integrity and any compatibility the move itself requires.
7. **Write accepted requirements into their canonical owners before implementation readiness.** A missed promotion blocks construction. It is not deferred to the next touch.
8. **Build, verify and review** completeness and necessity independently.
9. **Reconcile realization and evidence after construction.** That record describes what was built and proved. It does not establish the requirement.

The design answers how the target requirements are best met; the plan answers how to get there from what exists. Keep them distinct. Discovery may read source, consumers and operational evidence, and must distinguish required intent from implemented behavior and from demonstrated qualification. What is forbidden is deriving the target from inherited mechanisms. Do not promote existing behavior into a requirement because it exists, and do not drop a real requirement, or an unused but intended capability, so that its implementation can go. Clean-slate thinking is not permission to delete source or data.

| Work                                   | Starting point                                                                           |
| -------------------------------------- | ---------------------------------------------------------------------------------------- |
| New feature                            | Its requirements and how they relate to existing sets, before any machinery              |
| Evolution of an existing subsystem     | The revised requirement set first, then the whole affected mechanism assessed against it |
| Bug fix under an unchanged requirement | Cite the requirement and restore conformance; no requirement change, no Design           |
| Simplification, requirements unchanged | The same requirement set, used to compare the current and proposed implementations       |

Deliver it as progressive evolutions: select the next one, design it to the depth its risks require, freeze and accept it, build and verify it, then raise resolution later. A target is the desired next accepted state, not a complete production-mature architecture of the whole subsystem. Every selected evolution names its target requirements, the material gap, a bounded outcome and discriminating proof. If the requirements are already met, do not manufacture work. Revisions of a design document are not delivered progress.

**What a design must do:**

1. **One coherent decision authority per mechanism.** One designer, design or decision record owns the decisions about a given mechanism. It need not be one person or one document, but adjacent designs must not each decide parts of the same mechanism. Designs that already share one mechanism get a single decision authority at their next touch.
2. **Every mechanism serves a target requirement, and every capability has a consumer.** A mechanism that supports no requirement (including necessary integration, migration, safety and operational obligations) is not built or kept. An evolution builds a capability only for a consumer in that same evolution or for an intent the owner has expressed. Everything else stays a recorded candidate for a later evolution.
3. **State the final shape and what disappears.** The design shows the resulting mechanism (package and folder tree, responsibilities, state owners, interfaces) and names the code, configuration, tests and documents it replaces and deletes. Temporary coexistence needs a concrete obligation, its owner and its removal trigger.
4. **No committee union.** Convergence and review select one coherent design. They never merge adjacent proposals by keeping the union of their capabilities, modes or hosts.

### Start from the professional baseline

Before choosing or defending a material target, establish the simplest mainstream solution, independently of the inherited implementation and of author proposals. Apply the [standard-first procedure](architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure): the ordinary framework, SDK or library shape, its native boundaries and the minimal application code, then only the demonstrated gaps that need custom work. A proposal may be internally correct and still unacceptable because it is an unjustified custom system. Challenge requirements and mechanisms before spending on detailed architecture, proof and packets. Compare the credible conventional alternatives against the same complete target requirements and workload, and select the simplest one that meets all of them.

**Simplification.** Within the owner's outcome, designers simplify freely and record what they removed. Changes to protected outcomes (product behavior, intended capabilities, guarantees, contracts, infrastructure retirement) follow [simplification authority](work-authority.md#simplification-authority). Preserve owner-expressed intent, including in unratified designs.

## Progressive resolution

Think of rendering an image progressively: from nothing, to a coherent low resolution, then higher. Each evolution is a real change to the system. These are design concepts, not labels, scores or gates.

### Three independent dimensions

| Dimension              | What it is                                                                                                                     | What it is not                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Design resolution      | Breadth, sophistication, generality and detail of the selected evolution                                                       | Permission to weaken code, failure behavior or existing guarantees |
| Investigation depth    | Rigor needed to settle the decisions and risks in that evolution ([investigation depth](review-policy.md#investigation-depth)) | A requirement to design the whole future subsystem first           |
| Correctness and safety | Mandatory inside every implemented scope                                                                                       | Polish that can wait for a later evolution                         |

A deliberately simple system may be complete and correct for a limited set of supported capabilities. Low resolution never permits low-quality code, missing required failure behavior, authorization defects, unsafe transactions, data corruption, unbounded spending or weakened existing guarantees.

### Select the evolution and freeze it early

For substantial design, record a compact current-evolution boundary early in the existing design README or decision register. Capture, in proportion to the risk:

- the long-term direction and this evolution's meaningful outcome;
- the target requirement set: what is added, changed, removed and excluded, with the consumers or owner intent behind each capability;
- the final shape and what disappears: code replaced and deleted, anything kept beside it (why, who removes it, when);
- the measured current and estimated final size of the affected packages (`pnpm repo:footprint --base <ref>`), and why any growth is necessary compared with a smaller direct alternative;
- how construction splits into independent mechanisms that can be built in parallel;
- the material decisions and evidence required before implementation;
- falsifiable freeze and acceptance criteria;
- valuable candidates for a later evolution.

Recommend the smallest coherent evolution that delivers meaningful functionality, a useful foundation or the resolution of a consequential problem. Do not wait for the owner to define every boundary. Do not force a slice so small that it breaks an atomic correctness boundary. Narrowing or deferring a capability the owner intends needs owner approval; keep broader requirements discoverable and unchanged while that is pending. Do not silently expand or narrow the boundary.

### Stop when the evolution is sufficient

Proceed toward implementation when the evolution is coherent, its material decisions are resolved, indispensable evidence exists, acceptance is defined and the required reviews and owner acceptance are done. Recommend freezing it. Do not keep refining because a more sophisticated future architecture is possible, a later capability might be useful, another mechanism could be investigated, an abstraction could be generalized for a hypothetical consumer, Medium or Low findings remain, or the wider subsystem is not production-mature.

Further design work must answer a consequential unresolved question inside the evolution, or be an explicitly commissioned later investigation. At each substantive revision or returned verdict, apply [active lifecycle ownership](../references/planner-investigation-standard.md#active-lifecycle-ownership): assess the actual stage, review history, confidence gained and next milestone, and move on when the evolution is adequate. For a consequential alternative, prefer implementation evidence or a bounded discriminating experiment. A design checkpoint does not stop useful authorized work.

### Review the selected evolution

Reviewers judge the selected evolution and the integration boundaries it affects, not an imaginary final version of the subsystem. Keep material-architecture defense, independent review, exact candidate provenance, indispensable evidence, owner ratification and impact-based re-review. Do not require a fresh full review after every later evolution.

Distinguish:

1. defects and indispensable missing evidence in the current evolution;
2. unsafe integration with existing consumers, authority or guarantees;
3. intentional exclusions that are safely enforced;
4. worthwhile future functionality and refinement;
5. ordinary Medium and Low findings.

Only unresolved Critical and High findings that affect the selected scope block it ([severity](review-policy.md#finding-severity-and-blocking)). The absence of a future capability is not a defect. Capabilities in the design with neither a consumer in the evolution nor owner intent are a finding against the design, not an omission against the build. Declaring something out of scope does not permit a violated existing guarantee, an unsafe partial state or ambiguous authority: unsupported paths must be absent, disabled, refused or otherwise bounded. Packet readiness checks that the Changes fully and safely implement the accepted evolution, and nothing beyond it.

### Parallel design evolution and seam convergence

Prefer independently useful, complete evolutions across several subsystems in parallel. Do not serialize the programme to remove every rough seam in advance. A foundation may be accepted and land on main before its future consumers exist when its selected scope is coherent, its required proof passes, existing guarantees hold, and unqualified integration paths are absent, disabled or fail closed. This never permits an incomplete selected evolution, a weakened guarantee or a bypassed dependency, review, commission or qualification gate.

- **Own the seam, not the neighbor.** Identify the authoritative owner of shared semantics (identity, authority, data, effect, lifecycle, failure), the accepted contract or exact proposed revision, the actual consumers and the assumptions your slice relies on. Prefer one owner and a narrow contract over duplicate truth or circular dependencies. When an unaccepted counterpart is not needed for the bounded outcome, record the provisional offer and safely exclude the real integration; do not present an offer as approval. Settle indispensable shared semantics before affected construction.
- **Severity is not coordination urgency.** Mechanical drift (names, paths, exports, DTO mappings) is ordinary integration work. Capability gaps between safely bounded evolutions belong to the successor. Semantic drift (identity, persisted representation, lifecycle, authorization, transaction or effect meaning) needs early, targeted coordination when late repair would be material; hold only the affected scope. Critical or High conflicts (unsafe authority, durable integrity, security, financial custody, concurrency, incompatible guarantees) stop affected work; do not relabel them as integration debt. Do not file every not-yet-built interface as High.
- **Successors adapt.** A sufficient predecessor finishes without waiting for successors to perfect it. Successors consume accepted contracts and own the bounded adaptations they need, including authorized changes to predecessor source when their construction arrives. Record known imperfections, assumptions and compatibility gaps with their receiving owner in the existing records. Do not send routine naming, layout, convenience or safely deferred work backward. A transferred item is not a commission, a change of semantics or permission to edit another owner's active work.
- **Backward holds are exceptional.** Whoever proposes a hold names the concrete shared contract or defect, the evidence, the consequence for the predecessor's exit criteria, the affected scope and the latest safe decision point, and compares fixing now with successor-side adaptation. Costly-to-reverse architecture, incompatible durable semantics, unsafe authority, security, finance or data integrity, and missing indispensable evidence remain blocking. Resolve the narrow decision with its owner, break false dependency cycles, notify rather than block when no exit criterion is threatened, and release holds at checkpoints.
- **Coordinate at natural checkpoints.** During design, read adjacent contracts and record assumptions. Before freeze and construction, settle those indispensable to the scope. Before affected integration, refresh actual source and counterpart revisions, reconcile drift and prove the joint path. Communicate issue, evidence, owning boundary, affected scope, suggested resolution and latest decision point in existing documents. No global handshake, interface registry, committee or synchronization barrier.
- **Component fixtures, not fictional integration.** A contract-faithful, test-only counterpart may prove an independent component. It must enforce the component's invariants, never replace permission with an allow-all flag, hide unsafe writes or certify an unbuilt counterpart. Keep synthetic authority and data out of production composition. The later integrator rechecks actual contracts.
- **Accepted work exits.** A completed stage does not stay open as a support queue for later designs. Transfer future-consumer refinements to their receiving owners. Reopen accepted work only for a concrete material reason under existing authority and review.

### Keep later work discoverable

Record deferred capabilities, design hypotheses, unresolved future decisions, low-resolution areas, known limitations and Medium or Low findings in the durable technical owner or code-adjacent README under [durable engineering knowledge](../../REPOSITORY-STRUCTURE.md#durable-engineering-knowledge). The Design may point there but must not be the only record. Name why each item matters, its rough priority, why it is not selected now and what would reactivate it. Do not write algorithms, packets or estimates for speculative later work, and do not create a Change for every idea. Use the deferred Design and Change backlog only when independent tracking is justified. Future priority is distinct from finding severity, selection and readiness.

Progressive resolution adds no document types, committees, gates, certificates, maturity scores, ledgers, mandatory re-reviews or roles.

### Close an evolution and carry what was learned

After acceptance, use the existing lifecycle: promote only the accepted scope into canonical product and technical owners; prepare the authorized Change batch; freeze shared contracts and real dependencies; build in parallel; join each Change and pass the evolution's joint acceptance; reconcile documentation, evidence and status; archive. An isolated design implementation branch may hold an intentionally incomplete intermediate tree; main receives coherent source checkpoints only under [staged verification](verification.md#frequent-main-source-checkpoints-and-dependency-release).

At closure, record compactly in the existing design, evidence or session record: which assumptions were confirmed or disproved, which limitations became material, which later candidates are now justified, which ideas can be discarded and what the next meaningful capability could be. An accepted evolution leaves the active design tree; a later evolution resumes its history with explicit provenance and reconciliation to current source.

## Material design

Design, challenge, build specimens, experiment, defend, then implement. The objective is the simplest comprehensible system that meets the selected evolution's real requirements.

### Production workload and capacity

Design for the credible production use of the selected capability, independently of today's audience, fixtures, local hardware or initial deployment size. Being preproduction or a personal repository does not justify a weaker target. Do not assume hyperscale or build infrastructure for speculative demand either. Prefer ordinary mechanisms, a modest initial deployment and a credible, economical scaling path. A proof of concept may use smaller data; label its evidence level and do not infer production capacity from it.

1. **Derive a workload envelope** before selecting a mechanism whose fit depends on load, accumulated data or resource cost. Consider ordinary sustained use, heavy credible use and adverse but plausible combinations: a large or hot tenant, aggregate population, bursts, skew, concurrency, retries, recovery backlog and long-term retention. Estimate ranges from intended behavior, product limits, industry evidence and declared assumptions; quantify only the dimensions that could change the decision. No universal user count or benchmark quota. Where a business budget would decide the choice, propose a defensible target and explain the owner-dependent trade-off.
2. **Compare the strongest conventional candidates** on the same requirements, data, workload and guarantees, across CPU, memory, I/O, network, latency, contention, data growth, indexes, write amplification, backup and restore, external calls and operating burden as relevant. A convenience feature, smaller diff or passing happy-path test does not justify a material regression. Use native and maintained mechanisms first. Establish bounds, saturation behavior, backpressure and a growth route; do not provision replicas, sharding or extra services prematurely. Never silently reduce product scope, retention or guarantees to fit a candidate.
3. **Measure when it could change the selection.** Inspect the actual upstream mechanisms, then run or reuse bounded experiments with representative data, realistic distributions and discriminating adverse cases against the strongest feasible baseline. Measure physical resource use, not just logical counts. Use isolated provider-free experiments and explicit extrapolation instead of production-sized fleets. Distinguish measured results, derived estimates, assumptions and NOT RUN. If indispensable evidence is unavailable, name the smallest discriminator and hold the affected selection; never lower the target to fit the test environment.
4. **Record** workload assumptions, trade-offs, evidence, bottlenecks, safe limits and the scaling route in the owning Design or Change. Reviewers challenge them under [review policy](review-policy.md#what-every-review-checks). Before ratification, show the owner the material gains, losses and regressions from the incumbent. Routine settled details need no new capacity study; reuse qualified evidence.

### Design for change, not just the first use case

For a consequential design, the designer and the reviewer reason beyond the first consumer. Ask what is really being built, whether the product needs this foundation at all, and which credible changes in the coming months could expose a wrong boundary. Do not wait for the owner to supply counterexamples.

- Derive a small set of discriminating "what if" scenarios from product direction, adjacent consumers, operational needs, likely technology changes and professional knowledge. Separate established facts, credible hypotheses and speculation.
- For the consequential ones, trace the change through owners, contracts, persisted representations, authority and transactions, dependencies, tests and migration. Identify the stable invariants, the independent reasons for change and where change should stay local. Compare the direct implementation with a narrow seam; say what each costs now and what would force a coordinated rewrite later. Use [change-oriented architecture](../knowledge/architecture-decision-space.md#change-oriented-design-and-solid) as a diagnostic tool, not a pattern quota.
- Select the least costly architecture that keeps valuable, evidenced options open. Do not build a framework, rules language, extra service, configuration surface, speculative schema or unused abstraction for a hypothetical future. A future capability may stay unbuilt; what deserves attention now is a boundary that hardcodes a credible forthcoming variation into a hard-to-reverse contract. If no seam is justified, say why the later change is cheap.
- Record the scenarios, traced impact, chosen boundaries and deferrals in the existing decision record. Costly lock-in or a violated selected requirement can block; an absent safely deferred capability does not.

### External research is an engineering input, not optional decoration

For material framework, platform, protocol, library or practice decisions, apply the [standard-first procedure](architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure) before selection or escalation. Research current practice in upstream documentation, tagged source, release artifacts, standards and maintained real implementations. Investigate native capabilities, existing dependencies and credible alternatives before designing a bespoke mechanism. Evidence must decide the recommendation, not decorate a choice already made. At a real crossroads, compare candidates on the same requirements and use small executable specimens to settle uncertainties that could change the choice. When a clear conventional solution exists, recommend it and continue.

For material product or UX decisions, examine comparable products, established interaction and accessibility conventions, user needs and business trade-offs from real examples. Challenge the owner's initial proposal constructively; research cannot silently replace owner intent.

Record sources (URL, version or date, finding, implication, caveat), candidate fit, decisive results, remaining uncertainty and the recommendation in the current dossier. A citation is not live proof. Numerical settings need a workload, constraints and a measurement route. If indispensable access is unavailable, disclose the gap and gate only the dependent decision. No ornamental research on settled trivial fixes.

### Select the design posture

| Posture            | When and how                                                                                                                                                                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clean-slate target | Internals are fundamentally misaligned, disposable or untrusted. Name the excluded subtree; inspect requirements, adjacent contracts and environment instead. Do not copy its tree, algorithms, abstractions or tests. Reopen excluded internals only with owner permission for integration or cutover. |
| Evolutionary       | Proven behavior, data, compatibility or sound architecture warrants preservation. Establish target criteria first; keep justified implementation.                                                                                                                                                       |
| Focused fix        | An existing contract settles a narrow defect. No dossier or formal defense unless a material architecture question emerges.                                                                                                                                                                             |

Choose the posture at kickoff and revise it with evidence. Source exclusions and owner constraints stay binding.

### Work in the design space, not the packet queue

Use one scoped dossier in `work/designs/open/<area>/` for material new architecture or an evolutionary decision that needs a durable home: a short current entrypoint plus research, decisions, specimens, experiments and reviews. Keep it current-state under [documentation](documentation.md). Do not open a dossier for a settled-contract fix. Consolidate or split genuinely distinct design problems instead of accumulating amendments.

When a consequential decision depends on uncertain behavior of an SDK, database, infrastructure or runtime, build a small executable specimen of the actual pinned mechanism, including representative adverse behavior, before elaborating the design. Fixtures do not prove vendor behavior. If indispensable evidence is unavailable, gate the dependent decision. When local runtime is unavailable, work with the owner on bounded terminal experiments, read-only first.

A specimen answers a named question (interface, tree, manifest, SQL, mockup, prototype or sequence). Label it illustrative, executable or observed, and keep it in the dossier or an isolated sandbox; no shadow production subsystem. Keep a compact decision register: question, alternatives, discriminating observation, decision and remaining uncertainty, with the revision, command, expected distinction, actual result and limits. Prefer tests that could disprove the favored approach. Distinguish failed from unavailable evidence.

For owner-run terminal work, batch independent checks with expected results, bounds and stop conditions, skip unsafe dependent stages and interpret results together. Check remotely available facts first.

### Gate before implementation planning

Match the depth to the risk. Infrastructure, persistence or Kubernetes work is not automatically material architecture.

- **Focused work under settled contracts.** The accepted contract determines the solution. Focused source investigation and proportionate review; no dossier, no committee.
- **Evolutionary subsystem development.** Investigate the affected subsystem, keep relevant behavior, resolve material decisions and prepare the batch. Write a compact design artifact only when it records a real decision or risk. Review concentrates on consequential changes to architecture, interfaces, integration boundaries, safety guarantees and acceptance.
- **Material new architecture or substantial redesign.** The selected scope requires:
  1. a coherent current evolution with its target requirement set, meaningful alternatives, mechanisms each justified by a requirement, final shape and what disappears;
  2. concrete specimens and settled interface, lifecycle, security, state and failure contracts, and a feasible acceptance matrix;
  3. a source-grounded integration and cutover map: consumers, compatibility, authority, retained, replaced and retired state, rollback or refusal, and proof;
  4. passed [self-defense](#formal-defense) and the [independent committee](#mandatory-independent-design-committee) on the exact candidate, with decisive uncertainties evidenced or gated outside the slice;
  5. separate owner acceptance and promotion into permanent product and technical owners, presented with the [owner decision briefing](../references/owner-decision-briefing.md) including before and after repository structure.

Do not prepare packets for or dispatch material new architecture before these gates pass. Narrow authorized experiments may come first. A dependency-gated Change is not a design blocker. Proportionality never leaves consequential architecture for the implementer to decide, or skips proof an established guarantee requires.

### Design verification with the system

Before defense, select the actual tool and environment versions, access, fixtures, identities, isolation, resource admission, setup, public entrypoints, observations, fault injection, timeouts, cleanup and evidence. Test consequential feasibility with small experiments. Reuse existing tools. Distinguish native public-path proof from adapted or injected tests; never weaken production fences for testing.

Freeze a compact matrix: claim → normal and diagnostic negative case → evidence tier and environment → required result → the boundary where it is essential (Change join, main checkpoint, dependency release, or final acceptance and exposure) → owner. Essential safety, functionality and compatibility proof must pass at its boundary before exposure and final acceptance. Moving a check to its planned boundary does not downgrade it. Deferring past the evolution's final boundary needs explicit owner risk acceptance, a follow-up owner and a visible NOT RUN. Classify by consequence, not difficulty. A known material defect or missing indispensable proof blocks the acceptance that needs it. Retirement of old code and tests follows the [proof disposition table](verification.md#retiring-code-and-its-proof).

### Formal defense

Required for material new architecture and substantial redesign; evolutionary work gets a proportionate skeptical check; focused work gets none.

Once the evolution is coherent and specimens exist, the designer becomes a skeptical examiner. Build the strongest objections: a simpler or no-change alternative, and a counterexample that would invalidate the core premise. Check requirements coverage, the necessity of each mechanism and capability (does it have a consumer or owner intent?), economics, interfaces and authority, dependencies, concurrency, security and data integrity, failure, migration and rollback, resource use, ergonomics and maintainability. Walk successful, adverse and [future change](#design-for-change-not-just-the-first-use-case) scenarios. Sketch the simpler conventional architecture and challenge each custom mechanism against it, including configuration, tooling, dependency patches and source and test footprint. Ask what happens if an abstraction is removed. Prefer removing a mechanism or narrowing an unnecessary requirement over adding another safety layer around it.

Record the target revision and scope, ranked objections, evidence and limits, the disposition of each claim, revisions made and remaining decisive questions. Classify findings with the [severity policy](review-policy.md#finding-severity-and-blocking). The verdict is **DEFENDED** (no unresolved Critical or High finding in the accepted scope), **REVISE AND RE-DEFEND** or **EVIDENCE-GATED** (bounded slices allowed). No scores, fictional committees or unrun test claims.

Convergence means the evolution passed the defense its depth requires, with consistent specimens and contracts, a complete integration and preservation map and falsifiable acceptance. It is not proof of implementation, owner authorization or production maturity. Reopen the iteration for a wrong premise, an unjustified abstraction, a cross-boundary contradiction or repeated repairs that expose an architectural failure. When blocking findings recur in the same mechanism, reconsider its premise, scope and missing evidence before another correction pass, and recommend a simpler native solution, a narrower evolution or a decisive experiment.

### Mandatory independent design committee

**Required for material new architecture and substantial redesign, after self-defense and before owner acceptance, promotion or implementation planning of that scope.** Not required for focused work or for evolutionary work that keeps the accepted architecture and authority model. The committee reviews the [selected evolution](#review-the-selected-evolution) and the boundaries it affects. A later evolution is a new scope and does not reopen an accepted earlier one. The reviewer uses a context that did not author the candidate; another persona in the designer's chat is not independent.

**Submission.** Passed self-defense, a coherent target, the integration map and a feasible matrix. Freeze the candidate SHA, integration baseline, branch, dossier and exact scope, and pause edits to the reviewed scope. Supply a neutral launch prompt without expected answers. An early owner-requested review is a CONSULTATION: it does not accept the design. Do not submit a knowingly premature candidate.

**Initial review.**

1. Read the current integration-branch rules even if the design branch is older. Verify repository, baseline, branch and candidate. Missing critical access evidence-gates the affected scope.
2. Answer the design column of [what every review checks](review-policy.md#what-every-review-checks). Independently inspect the target, source, contracts, specimens, pinned external evidence and feasible proof. Establish the conventional solution from independent evidence before relying on the author's rationale or earlier verdicts. Apply [professional necessity review](review-policy.md#what-every-review-checks). Check that each mechanism has one decision authority and each capability has a consumer or owner intent. Derive and trace your own future change scenarios. Distinguish established defects, plausible risks and unknowns. Be demanding and fair: no invented objections, no rewards for volume, no unrelated implementation demands. Seek the complete set of discoverable material concerns in one pass; stop early only when missing access or incoherent instructions make further review unreliable.
3. Deliver the complete verdict, bound to the candidate SHA, baseline, scope, role and date, with evidence and limits, stable finding IDs with severity, closure criteria for blocking findings, and a verdict: `DEFENDED`, `REVISE AND RE-DEFEND`, `EVIDENCE-GATED` or `CONSULTATION`. A positive verdict states affirmative reasons and has no unresolved Critical or High finding in scope. Separate deferred advice from blocking corrections.
4. **Persistence.** A reviewer with write access writes `committee/pass-NN.md` on the reviewed branch and verifies it at the committed SHA. A read-only reviewer delivers the same verdict as Markdown or a scoped patch for the integration custodian, who checks that it matches the reviewed candidate and records it against that revision. A complete verdict awaiting persistence is not an incomplete review; do not repeat the analysis because a write is unavailable. Never attach a verdict to later edits, overwrite, force-push, silently substitute the candidate or lose review history. The reviewer does not redesign, merge to main, mutate live systems, spend or commission.
5. Report which of these are done: analysis, verdict delivered, verdict persisted and verified; owner ratification is still separate and implementation is not commissioned. Give a durable owner and disposition for every substantive deferred finding and remaining proof; the designer or custodian transfers them before retirement.

**Correction.** The designer fixes every known Critical and High finding in one coordinated batch, in the owning sections, with evidence or a reasoned rebuttal. Revisit the conventional baseline before adding machinery; prefer deletion or native composition. Repeated repairs that need new protocols, wrappers or layers around the same premise are a reason to challenge the premise. Replace the incorrect text, algorithm, decision table and proof plan in place; no review-response appendix or superseding document. The correction is complete only when the current candidate reads coherently without the old text. Medium and Low findings stay deferred.

**Subsequent review** is impact-based, preferably by the same reviewer ([review identity](review-policy.md#review-identity-and-evidence-reuse)). Verify the previously blocking findings and their fixes, changed contracts and assumptions, affected callers and dependencies, acceptance obligations and regressions introduced by the corrections; reuse unaffected evidence. A full review is warranted when the architecture changed materially, the correction is broadly cross-cutting or earlier evidence is invalidated. New Critical and High findings still block. Further passes need a remaining material risk. Owner ratification stays separate.

Neutral launch prompt:

> You are the independent architecture reviewer. Review repository <repo>, integration baseline <SHA>, design branch <branch>, candidate <SHA>, dossier <path>, scope <scope>. Read the current integration-branch rules and follow the mandatory independent design committee protocol, including finding severity and impact-based re-review. Review the actual architecture and evidence. First challenge the purpose and direction, then ask credible "what if" questions and trace future change through stable and variable responsibilities, contracts, data and dependencies. Check that each mechanism has one decision authority and each capability has a consumer or owner intent. Do not demand speculative future functionality. Deliver a complete verdict bound to that candidate SHA. Persist it when you have write access; otherwise deliver it for custodian persistence. Do not redesign or implement.

### Execution economics

After the required confidence exists, the planner turns the evolution into Changes and [mechanism cards](../references/task-execution-standard.md). Parallelism comes from independent mechanisms, never from splitting one mechanism by file. Do not split atomic safety boundaries or move unresolved decisions into execution. Freeze shared contracts and dependencies, and release independently ready Changes while later ones are still in review. Direct planner edits, delegated Changes or a hybrid are all legitimate; choose by access, cohesion, build needs, risk and total rework.

Commissioning a Design creates `implementation/<design-slug>` from the verified main revision holding the accepted dossier and packets, unless an authorized existing branch is grandfathered. Record the target and the Change dependency edges in the existing plan or catalog. Constituent Changes join only that branch; the Design custodian schedules main source checkpoints and final closure under [Git lifecycle](git-lifecycle.md#change-level-closure-and-design-integration). No Undertaking is required for the branch.

Infrastructure is delivered as a reproducible repository lifecycle: distinguish provisioning, repeat ensure, upgrade, workload proof and fresh-clone or cold-cluster acceptance. Manual actions are diagnostics or authorized maintenance, not hidden setup. Never infer that something is disposable or may be destroyed.

## Running a design investigation

A direct redesign request commissions scoped, non-destructive research, provisional specimens and isolated dossier writes, not implementation, promotion, live mutation, destruction or paid calls. Verify the repository, baseline, scope, exclusions and existing dossier first.

At kickoff identify the outcome, authority, assumptions, highest-risk unknowns, evidence methods and next review, and **begin substantive investigation in the same turn**. At the first substantive checkpoint create or resume the scoped design branch and persist the actual findings, source anchors, provisional decisions and evidence limits. Continue without repeated permission; stop for a consequential owner choice, an experiment only the owner can run, an evidence or access blocker, or completion. Do not ratify the design yourself. Revise owning sections in place. Specimens stay outside runtime paths. Use an isolated checkout or immutable retrieval, not a merge, to run experiments.

| Area                    | Questions                                                                                                            | Specimens and discriminating experiments                                                                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Infrastructure          | Native vs glue, identity, topology, persistence, secrets, ownership, permission, timeout, recovery                   | Pinned artifacts and values, actual render and inventory, read-only discovery, isolated install, reuse and failure, cold-cluster proof |
| Packages and libraries  | Domain boundaries, exports, dependency direction, type and runtime imports, state and effect ownership, errors       | Proposed tree, manifest and export map, consumers, dependency graph, compile and import negatives                                      |
| Distributed and backend | Composition root, auth and transport, command and query, transactions, retries and idempotency, shutdown             | Request sequences, schema and transaction specimen, concurrent requests, crash, replay and denial                                      |
| Frontend                | User journey, information hierarchy, state authority, routing, rendering and hydration, accessibility, visual design | Prototypes, browser screenshots, keyboard, mobile and long-content trials, loading, error and race checks                              |
| Data                    | Identity, invariants, cardinality, query workload, concurrency, retention, migration                                 | Example data, DDL, EXPLAIN, constraints, concurrent transactions, migration and rollback                                               |
| Cross-cutting           | Compatibility, seams, consumer transition, independent integration slices                                            | Consumer and old-to-new maps, vertical slice, migration rehearsal, regression and negative proof                                       |

Use the relevant lenses, not all six. Relevant [engineering knowledge](../knowledge/README.md) and task-scoped skills are design lenses, not authority over product intent or permissions.

| Good                                                                            | Bad                                                                                 |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A coherent frontend data and state target, audited consumers, bounded migration | Random hook extraction, a query library and a CSS rewrite without a selected target |
| A native mechanism that meets the actual invariant                              | Custom infrastructure glue without demonstrated need                                |
| One decision authority builds the single terminal its consumer needs            | Six adjacent designs converge on the union of their terminals and hosts             |
| A named workload, experiment and remaining evidence limits                      | "Production-grade" or "optimized" without falsifiable proof                         |
| A bounded evolution with full guarantees on what it supports                    | Waiting until every future capability and hypothetical consumer is designed         |

Reject implementation plans for material work that lack a target requirement set, a real source owner and evidence, a meaningful alternative for material decisions, a target → gap → change → proof trace, preserved invariants, what disappears, or feasible migration and stop conditions, when that absence is Critical or High. [Readiness review](../references/packet-readiness-review.md) applies this to delegated work. Medium and Low improvements do not reject a plan.

Repository text alone cannot ensure compliance. Actual independent review, owner authorization and evidence gates do.
