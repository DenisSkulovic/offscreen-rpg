# Decision rights | roles, approvals, permissions and stop conditions

**Owns:** who decides what, simplification authority, selection, informed owner decisions, completion and stop conditions, and resource permissions. The [process model](../../WORKFLOW.md#roles-and-decision-rights) defines the roles and approvals; [Git lifecycle](git-lifecycle.md) owns branch and merge custody. No rule grants access that is not available.

## Roles

The [role table](../../WORKFLOW.md#roles-and-decision-rights) is canonical. Roles name responsibilities, never a required client, vendor or model; there is no repository-wide default coding agent. The owner chooses the client per issue or batch, and a selection made in that client establishes the choice. Client-specific model routing belongs only in the client adapter. One agent may hold several roles, but a reviewer is never the author of what they review; a fresh conversation is one valid independent context.

Access and explicit authorization decide which mutations are allowed, not a role name. A read-only agent delivers artifacts and a write-authorized integrator commits them ([artifact handoff](../references/planning.md#artifact-handoff)). Do not attempt an unavailable write as a ritual.

## Simplification authority

Every change falls into one of three categories.

| Category                   | Examples                                                                                                                                                                                                                                                                      | Rule                                                                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Protected outcomes**     | Product behavior and intended capabilities; material architecture; safety, financial, authorization and durability guarantees; persisted and external contracts; infrastructure commitments and their retirement; spending; permissions; these rules and the quality controls | A material change needs explicit, scoped owner approval                                                     |
| **Implementation choices** | Helpers, internal types, private interfaces, module layout, local control flow                                                                                                                                                                                                | Engineers decide and simplify freely within the approved outcome                                            |
| **Unnecessary machinery**  | Superseded implementations, meaningless configuration, duplicate state, speculative generality, unused options and layers                                                                                                                                                     | Presumed removed once real consumers and guarantees are checked. **Keeping it is what needs justification** |

1. **Engineers simplify without further approval** when behavior, intended capabilities, contracts, architectural boundaries and guarantees are kept. List what you removed in the handoff so reviewers can check it.
2. **Every abstraction earns its place:** it hides meaningful complexity from its callers, establishes a necessary boundary (security, transaction, dependency, ownership, external provider; one implementation can be legitimate) or serves actual consumers. A hypothetical future use is not enough.
3. **Each fact has one authoritative owner.** An invariant may be enforced at several trust boundaries when each has its own purpose; repeating a check inside one boundary is duplication.
4. **Protected outcomes stay with the owner.** Never silently remove, narrow, defer or change the meaning of a capability the owner intends, including intent recorded in a proposal not yet approved. Never retire infrastructure because nothing uses it today. If unsure whether something is an owner requirement, ask.
5. **Proposing a change to a protected outcome.** Do the engineering first: the issue, current intent, proposed change, benefit, lost capabilities or changed guarantees, trade-offs and scope, presented as an [owner decision](#informed-owner-decisions). Batch such questions. Proposing is not adopting: keep the existing direction while approval is pending and continue unaffected work. A request to review, align, finish or implement a design is not approval of a protected-outcome change.
6. **Challenge stays open.** An accepted, implemented or reviewed mechanism binds execution but remains open to challenge on evidence. Do not reopen settled decisions without a concrete reason.

## Selection and authorization

- **Investigation is not implementation.** A request to redesign or investigate authorizes non-destructive research, prototypes and their ordinary execution under [resource permissions](#resource-authority-and-live-operations), and writes to the design proposal. It does not authorize baseline changes, product implementation, deployment, provider spend or destructive operations. A request to plan is not a selection.
- **Baseline approval and selection are separate.** Approving an architecture does not select its implementation.
- **Selection.** [work/QUEUE.md](../../work/QUEUE.md) names the selected work; an owner-named issue or batch may coexist with it. An operation issue also needs exact authority for the operation it performs.
- **Scope of a selection.** Selecting an issue authorizes its routine lifecycle through merge, not unlisted successors or unassigned heavy or live verification.
- **Routine route.** For level 1 work, an explicit owner instruction to implement a named, bounded outcome under settled requirements is the selection; no separate plan approval or plan review. Record baseline revision, target, scope and exclusions, prerequisites and the verification plan in the issue record before editing source.
- An unresolved material decision or a missing permission stops the affected scope.

## Informed owner decisions

**Engineering judgment belongs to the engineering roles; authorization belongs to the owner.** Before escalating, find out the discoverable facts, conventions, available dependencies and material alternatives under [standard-first engineering](architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure). Resolve ordinary technical details yourself. For a decision that needs the owner, present a recommendation with evidence and concrete trade-offs; the owner should never have to guess the implementation.

- Ask the owner only for product, experience or business priorities, trade-offs that depend on their values or constraints, protected-outcome changes, or permissions.
- Do not disguise an investigation you did not do, missing evidence or an SDK behavior question as an owner decision. Run safe experiments, or hand over the smallest executable request.

Every request for baseline approval, selection, acceptance or an exceptional permission comes with a [decision briefing](../references/decision-briefing.md). A clear prior selection stays valid; do not ask again for routine steps or merges. Record the decision in the work item. A review verdict, a published artifact or a generic acknowledgement is not owner authorization.

## Dependencies do not make work unready

Fully settled work may be Ready while its predecessors are still in progress; it starts when the predecessor's postconditions are verified. Mechanical reconciliation is allowed then; inventing architecture is not. **Blocked by planning** means a Critical or High defect in the plan: a named material decision, authority, safety, source or semantic contradiction. It does not mean ordinary dependency order, separately owned heavy verification or deferred Medium and Low findings.

A selection may name a batch; its eligible issues then proceed on the planned dependency and ownership schedule without per-issue approval. Dependencies are individual edges: start an issue when its own prerequisites hold, not when an unrelated issue or a whole wave finishes. A blocked issue does not stop unrelated work. Keep separate worktrees, branch ownership, shared-file serialization, resource isolation and one serialized merge at a time per target. Across designs, apply [parallel increments and their interfaces](design.md#incremental-delivery).

## Completion and stop conditions

A selection authorizes the full routine lifecycle of that issue. Resolve the issue record, target, prerequisites and permissions; finish the work and its assigned checks, which always include `pnpm check:structure`; close it under [Git lifecycle](git-lifecycle.md#closing-an-issue); and return a factual verification record. Do not stop at an intermediate result while safe steps remain, and do not start an unselected successor. The planner role likewise delivers the complete assignment it was given, continuing through internal checkpoints. Switching client never changes scope, verification or permissions; resume only from a verified handoff with exclusive worktree ownership. Do not claim progress the environment cannot perform.

**Not a reason to stop:** a finished subtask, a clean intermediate commit, a passing focused test, a finished source diff, an optional improvement, a different selector after an explicit selection, ordinary docs, Git or cheap-test work, or a wish for another opinion. Pending epic-level acceptance does not stop an issue whose own Definition of Done is met when the epic allows the merge.

### Genuine early-stop conditions

Stop the affected work for: an unresolved design, authority, transaction or safety contradiction; a paid, destructive or live permission not granted; a missing indispensable prerequisite or environment; an unsafe collision; failing required verification; or repeated unexplained failure.

- A compiler, import or fixture failure the subtask already declared as unfinished downstream work is not a debugging campaign.
- An unexpected local failure gets one focused diagnosis and one materially changed retry. If it still fails, report the subtask, file and symbol, the failed assumption, the smallest reproducer and the concrete question.
- A dirty or uncertain ownership state stops further writes until it is reconciled.

## Resource authority and live operations

**Development resources.** An issue or worktree does not require running services. Check current commands and prerequisites in [run Storyhand locally](../../docs/guides/fresh-clone-bootstrap.md) and the [environment requirements](../../docs/system/engineering-environment.md#local-environments). Work source-only first and start only what the work needs. Never take over a foreign environment. On partial startup, memory pressure or OOM, stop only your own processes and Compose services, keep database, object and Temporal data, report contention and back off. Never kill foreign processes, remove the release cluster, or treat a stopped process as permission to destroy data.

**Standing experiment authority.** An assigned investigation, design, review or selected issue includes proportionate provider-free evidence gathering without separate approval: source inspection, public dependency acquisition, isolated prototypes, builds, tests, browser checks, benchmarks and SDK prototypes, including disposable local processes, databases and services with synthetic data that the assignment creates, uses and cleans up. Conditions:

- Set finite time, process, memory and disk limits for the actual capacity; check other active work and serialize heavy jobs.
- Use unique scratch locations, resource names and loopback ports; inspect exact targets and side effects first.
- Use isolated dependency configuration, no credentials or private data, pinned trustworthy sources, inspected lifecycle scripts and no unnecessary network access during execution.
- Never use an existing database or shared service because it is local. Clean up only what this assignment created.
- Keep assignment exclusions and resource leases. Do not launch an unassigned broad qualification campaign, and do not claim a prototype certifies product integration.
- A missing disposable prerequisite is not a blocker: start it with ordinary safe local tooling. Disposable permission never extends to external or user-owned data.

Ask the owner only at a real exceptional boundary: paid or provider-facing operations under [spending](spending.md), protected data or secrets, destructive, shared or live infrastructure mutation, material unbudgeted resource cost, an explicit owner restriction, or a protected-outcome decision or selection. Name the boundary. Paid calls, deployment, secrets and protected mutation always need explicit authority.

## Where status lives

[Repository structure](../../REPOSITORY-STRUCTURE.md) owns placement and retention; the work catalogs own navigation. Exact status comes from the issue record, the epic plan, the actual branch and the evidence, never from a summary. Follow [shared-record custody](git-lifecycle.md#shared-records) for catalog edits. `open/` holds every current issue whatever its state; `backlog/` holds genuinely deferred work. Move work into `open/` when it becomes current, and never move a current blocker to the backlog. Medium and Low findings do not automatically create backlog items.
