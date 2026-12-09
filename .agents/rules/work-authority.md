# Work authority | who decides, selection and commission

**Owns:** who decides what, simplification authority, permissions, readiness, commission and dependency release. The [queue](../../work/QUEUE.md) owns default selection; [taxonomy](../../work/WORK-TAXONOMY.md) owns classification; [Git lifecycle](git-lifecycle.md) owns branch and integration custody. No policy grants access that is not available.

## Engineering roles

Roles name responsibilities, never a required client, vendor or model. There is no repository-wide default coding agent. The owner chooses the client per Change or named batch; a commission issued in that client establishes the choice. A planner handoff without a named client stays portable. Client-specific model routing and tool mechanics belong only in the client adapter. One agent may hold several roles. When a review must not reuse the author's context, the independent reviewer is not the author of the candidate; a fresh chat is one valid independent context.

| Responsibility             | Decides or owns                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner                      | **What the system must accomplish:** the protected outcomes below, ratification, commission and live-operation permission                                                                   |
| Designer                   | The product or technical target, alternatives and the selected meaning, inside the owner's intent                                                                                           |
| Planner                    | **The simplest sufficient mechanism:** source investigation, boundaries, contracts, real alternatives, the proof plan, what gets replaced, mechanism cards and batches                      |
| Implementer or coordinator | **The quality of the resulting implementation:** coherent rewriting, removal of unnecessary machinery inside the approved outcome, local engineering decisions, focused checks and receipts |
| Independent reviewer       | **Whether the result deserves to exist in that form:** a verdict on a candidate the reviewer did not author ([review policy](review-policy.md))                                             |
| Acceptance lead            | Required heavy or designated acceptance of an exact revision                                                                                                                                |
| Integration custodian      | Shared joins and persistence of delivered artifacts                                                                                                                                         |

Access and explicit authorization decide which mutations are allowed, not a role name or client brand. A read-only agent delivers artifacts; a write-authorized local custodian persists them. Do not attempt an unavailable write as a ritual. The [artifact handoff](../references/planner-investigation-standard.md#artifact-handoff) is the route when the assigned role cannot write.

## Simplification authority

Every change falls into one of three categories:

| Category                   | Examples                                                                                                                                                                                                                                                                      | Rule                                                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Protected outcomes**     | Product behavior and intended capabilities; material architecture; safety, financial, authorization and durability guarantees; persisted and external contracts; infrastructure commitments and their retirement; spending; permissions; these rules and the quality controls | A material change needs explicit, scope-bound owner approval.                                                |
| **Implementation choices** | Helpers, internal types, private interfaces, module layout, local control flow                                                                                                                                                                                                | Engineers decide and simplify freely within the approved outcome.                                            |
| **Unnecessary machinery**  | Superseded implementations, meaningless configuration, duplicate state, speculative generality, unused options and layers                                                                                                                                                     | Presumed removed once real consumers and guarantees are checked. **Keeping it is what needs justification.** |

1. **Engineers simplify without further approval.** Any role may simplify the implementation of an approved outcome when behavior, intended capabilities, contracts, architectural boundaries and guarantees are kept. List what you removed in your handoff so reviewers can check it.
2. **Every abstraction earns its place.** It must hide meaningful complexity from its callers, establish a necessary boundary (security, transaction, dependency, ownership or an external provider; a boundary with one implementation can be legitimate) or serve actual consumers. A hypothetical future use is not enough.
3. **Each fact has one authoritative owner.** The same invariant may be enforced at several trust boundaries when each has its own purpose. Repeating a check inside one boundary is duplication.
4. **Protected outcomes stay with the owner.** Never silently remove, narrow, defer or change the meaning of a capability the owner intends, including intent recorded in an unratified design. Never retire infrastructure because nothing uses it today. An intended capability or a required production safeguard is protected even without a current consumer. If you are unsure whether something is an owner requirement, ask.
5. **Raising a protected-outcome change.** Do the engineering work first: the issue, current intent, proposed change, benefit, lost capabilities or changed guarantees, trade-offs and affected scope, presented as an [owner decision](#informed-owner-decisions). Batch such questions where practical. Proposing or investigating is not adoption. Keep the existing direction while approval is pending and continue unaffected work. A request to review, align, finish or implement a design is not approval of a protected-outcome change.
6. **Challenge stays open.** An accepted, implemented or reviewed mechanism binds execution but remains open to challenge on evidence. Raise credible evidence of unnecessary complexity or invalidated assumptions; do not reopen settled decisions without a concrete reason.

## Selection, commission and permissions

- **Investigation is not implementation.** A scoped redesign request authorizes non-destructive investigation, specimens, their ordinary execution under [resource authority](#resource-authority-and-live-operations) and dossier work. It does not authorize policy promotion, product implementation, deployment, provider spend or destructive operations. A planning-only request is not a commission.
- **Ratification and commission are separate.** Owner acceptance of material architecture does not commission implementation. The [design method](target-driven-renewal.md) owns the design gate.
- **Selection.** `work/QUEUE.md` is the only global selector; an explicit owner-named Change or batch may coexist with it. A standalone Task uses that selector, not a T-ID, and needs exact operation authority.
- **What a commission covers.** A Change commission authorizes its routine assigned lifecycle, not unlisted successors or unassigned heavy or live proof.
- **Compact direct route.** For the [compact direct route](review-policy.md#investigation-depth), an explicit owner instruction to implement a named, bounded outcome under established contracts is the commission; no separate plan ratification or readiness approval is needed. Record the actual baseline, target, scope and exclusions, prerequisites and proof in the compact Change before editing implementation source.
- An unresolved material decision or missing permission stops the affected scope.

## Informed owner decisions

**Engineering judgment belongs to the engineering role; owner authorization is separate.** Before escalating, investigate discoverable technical facts, conventions, available dependencies and material alternatives under [standard-first engineering](architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure). Resolve ordinary technical details within the approved architecture and scope. For a decision that needs the owner, present a settled recommendation with evidence and concrete trade-offs; the owner ratifies or rejects it and does not have to guess the implementation.

- Ask the owner only for genuine product, experience or business priorities, trade-offs that depend on their values or constraints, required scope or architecture decisions, or permissions.
- Do not disguise an unperformed investigation, missing evidence or an SDK behavior question as an owner decision. Get the facts through safe scoped experiments; if you cannot run them, supply the smallest executable handoff or request the specific missing access.

**Briefing.** Every request for material owner ratification, commission, acceptance or exceptional permission first presents the [owner decision briefing](../references/owner-decision-briefing.md): the exact decision, a visual summary, the current versus proposed file map, change scale, impact, alternatives, evidence and remaining gates. This is how existing gates are presented, not an extra gate. A prior explicit commission stays valid; do not request repeated approval for routine tasks or Change joins. Record the actual decision in the existing lifecycle record. A review verdict, a published artifact or a generic acknowledgement is not owner authorization.

## Dependency readiness is not a planner blocker

Fully settled work may be Ready (dependency-gated) before its predecessors land. Commissioned tasks may dispatch after verified prerequisite receipts and source postconditions; mechanical reconciliation is allowed, inventing architecture is not. PLANNER-BLOCKED means a Critical or High defect: a named material decision, authority, safety, source or semantic contradiction. It does not mean ordinary dependency order, separately owned heavy proof or deferred Medium or Low findings. Verify commission, source and branch before dispatch.

Across Designs, apply [parallel design evolution and seam convergence](target-driven-renewal.md#parallel-design-evolution-and-seam-convergence): accept independently complete foundations, record real integration obligations, and stop only the affected unsafe or unresolved scope.

The planner delivers the complete authorized assignment. Continue through internal checkpoints until it is complete or a genuine stop applies: a consequential unresolved decision, a permission boundary, unavailable indispensable source or evidence, a blocker to further useful work, or a material contradiction that needs owner judgment. Continue unaffected work, batch owner questions and owner-run experiments, and do not ask the owner to reauthorize commissioned work. Do not claim background progress the environment cannot perform.

A Ready Change is not commissioned. An explicit commission may name a batch; its eligible Changes then proceed on the established dependency and ownership schedule without per-task approval. Dependencies are individual edges: release a commissioned Change when its own prerequisites hold, not when an unrelated Change or a whole wave finishes. A blocked Change does not stop unrelated work. Keep separate worktrees, branch ownership, shared-file serialization, resource isolation and one serialized join at a time per target. Architecture authority, planning readiness, dependency readiness, commission, execution, live permission, integration and final acceptance remain separate.

## Commission completion and stops

A named commission authorizes the full routine lifecycle of that Change, not another scope or test campaign. Resolve packet, target, prerequisites and permissions; complete the work and its assigned checks, which always include `pnpm check:structure`; perform the [Change-level closure](git-lifecycle.md#change-level-closure-and-design-integration); and return the factual receipt. Do not stop at an intermediate result while safe commissioned steps remain. No uncommissioned successor. Switching client never changes accepted scope, proof or permissions; resume only from a verified handoff with exclusive worktree ownership.

### What is _not_ a legitimate reason to linger or stop

A completed child, a clean intermediate commit, a passing focused test, a finished source diff, an optional future improvement, a different global selector after an explicit commission, ordinary docs, Git or cheap-test work, or a wish for another planner opinion. Pending design-level acceptance is not a blocker when the Design permits the source join or main source checkpoint. Close the Change through its own join and clean retirement when its Change-level evidence exists. Keep separately owned joint proof recorded on the implementation branch (and on main after a checkpoint), and release only the eligible consumer edges. Do not relabel a required Change-level gate as optional or inflate scope.

### Genuine early-stop conditions

Stop the affected work for an unresolved design, authority, transaction or safety contradiction; ungranted paid, destructive or live permission; a missing indispensable prerequisite or environment; an unsafe collision; failing required proof; or repeated unexplained failure.

- A compiler, import or fixture failure that the card already declared as unfinished downstream work is not a debugging campaign.
- An unexpected local failure gets one focused diagnosis and one materially changed retry. If it still fails, return the card, file and symbol, the failed assumption, the smallest reproducer and the concrete question. No repeated timeout tuning or expensive-model upgrade.
- A dirty or uncertain ownership state stops further writes until it is reconciled.

## Resource authority and live operations

**Development resources.** A Change or worktree does not require running services. Check current commands and prerequisites in [host development](../../docs/runbooks/development.md) and the [environment contract](../../docs/technical/platform/developer-environments.md). Work source-only first and start only what the work needs. Never seize a foreign environment. On partial startup, memory pressure or OOM, stop only your own processes and Compose services, keep database, object and Temporal data, report contention and back off. Never kill foreign processes, remove the release cluster, or treat a stopped process as permission to destroy data. No invented commands or stale status.

**Standing experiment authority.** An assigned investigation, design, review or commissioned implementation includes proportionate provider-free evidence gathering without separate owner approval: source inspection, public dependency acquisition, isolated prototypes, builds, tests, browser checks, benchmarks and native SDK specimens. This includes disposable local processes, databases and services with synthetic data that the assignment itself creates, uses and cleans up. Conditions:

- Set finite time, process, memory and disk limits for the actual capacity; check other active assignments and serialize heavy work.
- Use unique scratch locations, resource names and loopback ports; inspect exact targets and side effects before running anything.
- Use isolated dependency configuration, no credentials or private data, pinned trustworthy sources, inspected lifecycle scripts, and no unnecessary network access during execution.
- Never use an existing database or shared service merely because it is local. Clean up only what this assignment created.
- Keep assignment exclusions, resource admission and lease mechanisms, and platform and tool permissions. Do not launch an unassigned broad qualification campaign, and do not claim specimen results certify product integration.
- A missing disposable prerequisite is not a blocker: start it with ordinary safe local tooling. Disposable permission never extends to external or user-owned data.

Ask the owner only when an action crosses a real exceptional boundary: paid or provider-facing operations under [spending](spending.md), protected data or secrets, destructive, shared or live infrastructure mutation, material unbudgeted resource cost, an explicit owner restriction, or a material product or architecture decision or construction commission. Name the concrete boundary. Paid calls, deployment, secrets and protected mutation always need explicit authority. [Spending](spending.md) and [verification](verification.md) keep their own contracts.

## Current work and lifecycle status

[Repository structure](../../REPOSITORY-STRUCTURE.md) owns placement and retention; the [Design catalog](../../work/designs/README.md) and [Change catalog](../../work/changes/README.md) own navigation. Exact status comes from the scoped Design, Change or group register, the actual target and evidence. Follow [shared-file custody](git-lifecycle.md#shared-work-management-file-custody) for catalog reconciliation; do not duplicate routine status writes.

Open is the current execution horizon: every owner-intended current Change, whether proposed, planner-blocked, dependency-gated, Ready, commissioned, in progress or acceptance-pending. There is no sprint-size cap. Backlog is genuinely deferred work; move work into open when it becomes current, and never move a current blocker to backlog. Open does not mean Ready or commissioned. Medium and Low findings do not automatically create backlog work. The [Git closure contract](git-lifecycle.md#change-level-closure-and-design-integration) owns archive and join order; [verification](verification.md) owns truthful evidence.
