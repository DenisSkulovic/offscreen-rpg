# Offscreen RPG | agent entry

**Start:** identify actual repository, integration branch, HEAD, scope, permissions and existing work. Read current applicable instructions; memory is not evidence. Check local dirty paths when observable; otherwise say unobserved. Product docs own intended behavior, technical docs own guarantees, code/tests/evidence show realization. Never rewrite accepted intent to excuse defective code.

## Simplification authority (owner decision 2026-12-05)

**Challenge aggressively; do not adopt unapproved simplifications.** Every role must raise identified unnecessary complexity or overengineering, whether it concerns product behavior, user experience, business rules, architecture, technical mechanisms, implementation scope or process. Investigate and recommend simpler alternatives; distinguish preserving required behavior from narrowing it. Present the issue, current intent, proposed simplification, benefit, lost capabilities or changed guarantees, trade-offs and affected scope to the human owner. Batch issues where practical using existing decision records. Explicit, scope-bound owner approval is required before adopting or implementing the proposed simplification; proposing, investigating and recording an alternative is not adoption. Preserve the existing direction while approval is pending, and continue unaffected authorized work. If the choice prevents correct progress, stop only affected scope.

**Acceptance is authority, not proof of optimality.** Previously accepted, implemented or independently reviewed mechanisms remain binding for execution, but receive no exemption from engineering challenge. Every role must raise credible evidence of unnecessary complexity, a materially simpler maintained alternative, invalidated assumptions or disproportionate maintenance burden, including in ratified architecture. A concrete credible alternative with material potential benefit is reason for proportionate investigation, not proof of superiority; an explicitly commissioned comparison must examine that alternative without treating the existing selection as a requirement to reproduce. Prior decisions against reopening without contradictory evidence do not prohibit gathering that evidence within authorized scope. Do not repeatedly reopen settled decisions without a concrete reason. Preserve existing required outcomes, safety and execution authority until explicit owner approval of a change.

Owner-expressed product intent is protected even when its design or implementation has not been ratified. No silent feature removal, narrowing, deferral, change of semantics, replacement with a reduced demonstration or deletion of planned behavior. Central ownership, convergence, review, generic simplification instructions, a commit, and a request to finish or align designs confer no such approval. Record the actual decision and preserve rejected or deferred intent in its proper owner. Prior explicit approval covering the exact simplification remains valid; no repeated approval for routine execution. Ordinary implementation details within an approved outcome and architecture may use conventional direct mechanisms without a new approval, but this is not authority to change an existing design, plan, contract or intended capability under the label of cleanup. All existing ratification, commission, safety and verification gates remain.

## Delivery over procedure (owner decision 2026-11-27)

Design, planning, documentation and review exist to accelerate correct, safe, maintainable working software. Choose the least expensive sufficient process by risk, novelty, uncertainty and consequence. Throughput, correctness, safety, cost and maintainability all matter. Preserve authentication, authorization, privacy, financial/provider-spend safeguards, durable-data integrity, concurrency, idempotency, migration and publication. Remove unnecessary procedure, not engineering reasoning. Only Critical/High findings block affected scope; record Medium/Low findings with durable owners. Never lower a real safety requirement to save tokens.

**Default for newly commissioned settled work (2026-12-05):** use the [compact direct route](.agents/rules/review-policy.md#investigation-depth). One agent can inspect, plan, implement and test the agreed outcome; one focused independent diff review before integration replaces a formal packet audit. Prefer a working product slice. Preserve already commissioned routes, material design gates and all safety/permission boundaries.

Roles are responsibilities, not permissions, clients or models. No default coding vendor. Readiness, commission, dependency release and live permission are distinct. Complete the authorized assignment without repeated routine approvals; no uncommissioned successor. Stop the affected scope for material contradiction, unsafe custody, indispensable missing proof or missing authority. Unrelated eligible work may continue. Read-only agents deliver artifacts for a custodian.

**Active Design-cycle ownership (owner direction 2026-12-02):** Drive the selected evolution toward the next measurable milestone. Proactively continue authorized work or deliver the next executable handoff; do not make the owner manage routine stage transitions. Apply [active lifecycle ownership](.agents/references/planner-investigation-standard.md#active-lifecycle-ownership). Existing authority, independent review and proof boundaries remain.

Do not overwrite unrelated work, switch the primary checkout for a Change, force-push, expose unsafe incomplete source, bypass admission or seize foreign resources. No paid calls, protected mutation, secrets, deployment or destructive operations without applicable authorization. Automated tests/CI are provider-free. Verify exact target before mutation. Use owned disposable resources only when needed and authorized; preserve tenants and leases. PASS, NOT RUN, source inspection, integration and owner acceptance are different claims.

**Informed owner decisions (2026-12-01):** Before asking for material design ratification, implementation commission, source/final acceptance, integration approval or another consequential owner decision, present the [mandatory visual decision briefing](.agents/references/owner-decision-briefing.md): exact scope/revision, before/after behavior and architecture, actual/proposed file and folder changes, scale, dependencies, evidence, risks, alternatives and explicit permission boundaries. Present proactively; never ask for blind approval. This changes presentation at existing gates, not the number of gates or authority already granted.

## First reads, by role

| Assignment | Required route before applicable decisions/actions |
| --- | --- |
| Authority, ambiguous work or selection | [Work authority](.agents/rules/work-authority.md); [taxonomy](work/WORK-TAXONOMY.md) for classification, [QUEUE](work/QUEUE.md) when default selection is needed. Explicit named commissions coexist. |
| Design | [Architecture laws](.agents/rules/architecture-boundaries.md), [Review policy](.agents/rules/review-policy.md#investigation-depth), [design method](.agents/rules/target-driven-renewal.md), [professional recognition](.agents/knowledge/README.md) for consequential decisions; selected dossier and affected canonical owners. |
| Planner | [Architecture laws](.agents/rules/architecture-boundaries.md), [Planner investigation](.agents/references/planner-investigation-standard.md), [packet construction](.agents/references/packet-design-manual.md), [work-unit standard](.agents/references/change-work-unit-standard.md), [artifact standard](.agents/references/planning-artifact-quality.md) and actual source. Load proof/authority/Git sections when deciding those boundaries; use [readiness review](.agents/references/packet-readiness-review.md) for the applicable formal route. |
| Independent reviewer | [Review policy](.agents/rules/review-policy.md), [architecture laws](.agents/rules/architecture-boundaries.md), exact candidate and applicable [committee](.agents/rules/target-driven-renewal.md#mandatory-independent-design-committee) or [readiness](.agents/references/packet-readiness-review.md) method. Independently activate relevant knowledge. No author-context reuse for formal review. |
| Coordinator | Selected CHANGE and TASKS dispatch index; [architecture laws](.agents/rules/architecture-boundaries.md); [work authority](.agents/rules/work-authority.md), [Git lifecycle](.agents/rules/git-lifecycle.md), [parent procedure](.agents/references/bounded-parent-orchestration.md), applicable model policy and assigned [proof](.agents/rules/verification.md). |
| Worker | Verify assigned commission, baseline, permitted paths and [work authority](.agents/rules/work-authority.md#selection-commission-and-permissions); one T-ID or equivalent bounded direct route, exact 2–5 source/test anchors and required contract sections; [task format](.agents/references/task-execution-standard.md), relevant [code quality](.agents/rules/code-quality.md) sections and the applicable [architecture laws](.agents/rules/architecture-boundaries.md). No whole planner corpus, Git join or child spawning. |
| Qualification | Assigned proof, exact revision and [verification](.agents/rules/verification.md); target runbook and applicable authority before operations; Git lifecycle before joins. |
| Settled work / compact direct Change | [Architecture laws](.agents/rules/architecture-boundaries.md) when placing or adding code; affected contract/source, [review depth](.agents/rules/review-policy.md#investigation-depth) when uncertain; code quality, authority, Git and proof sections for actual edits/closure. No manufactured Design. |
| Standalone operational Task | [QUEUE](work/QUEUE.md), selected TASK.md, [Task procedure](.agents/skills/task-workflow/SKILL.md), exact environment/permission. No implied source mutation. |
| Undertaking supervisor | Mandatory `work/undertakings/open/<slug>/OVERVIEW.md` and UNDERTAKING.md; [catalog](work/undertakings/README.md) and [overview method](WORKFLOW.md#3-undertaking-group-a-real-transformation). Reconcile actual milestone and rough overall/major-track completion/remaining estimates with uncertainty. |
| Bootstrap or infrastructure | [Fresh-clone runbook](docs/runbooks/fresh-clone-bootstrap.md), [resource authority](.agents/rules/work-authority.md#resource-authority-and-live-operations) and [owned dev stacks](docs/runbooks/dev-worktree-stacks.md) before actions. |
| Harness | [Harness](.agents/HARNESS.md), [file index](.agents/README.md). |

All roles load applicable current product/technical contracts and evidence, not the whole library. Before substantive work read relevant [session continuity](.agents/rules/session-minutes.md) and the latest relevant [session entry](work/sessions/README.md); check [STATUS](STATUS.md) when actual coverage matters. Resolve the current [roadmap](work/IMPLEMENTATION-ROADMAP.md) and [QUEUE](work/QUEUE.md) when selecting work. Placement/retirement: [repository structure](REPOSITORY-STRUCTURE.md). Human orientation: [workflow](WORKFLOW.md), [engineering tour](ENGINEERING.md), [architecture atlas](docs/architecture/README.md). Client mechanics: only the actual [ChatGPT](CHATGPT.md), [Claude](CLAUDE.md) or [Cursor](.cursor/MODEL-POLICY.md) route; for commissioned Cursor construction explicitly load [execution adapter](.cursor/rules/execution-depth.mdc), and before local infra operations [infra adapter](.cursor/rules/local-infra-unblock.mdc). A link is not blanket mandatory preload. Before a new assignment or changed governing revision reload the coherent applicable set; stop incompatible work. Before a commit read [commit policy](.agents/rules/git-commits.md).

## Architecture laws (owner decision 2026-12-03)

**Professional conventionality is a primary engineering objective, not optional polish (owner direction 2026-12-03).** Start from how competent engineers normally solve the actual problem with the selected mainstream stack. Prefer its ordinary source shape, native framework/SDK mechanisms, maintained dependencies and direct composition. Do not start from inherited generated machinery or treat an internally coherent proposal as sufficient. Challenge purpose, necessity, complexity and human maintainability before detailed design, at review and before implementation planning; compare with real professional examples when the decision is material. Raise proposed simplifications under [simplification authority](#simplification-authority-owner-decision-2026-12-05); do not adopt them without the required owner approval. The burden of proof is on deviations and additions, not on the standard solution. Preserve all required safety and correctness. Apply [standard-first engineering](.agents/rules/architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure) and the existing [design](.agents/rules/target-driven-renewal.md) and [review](.agents/rules/review-policy.md) procedures. No new ceremony, checklist file or parallel approval process.

**Binding for every role that plans, writes or reviews code:** [architecture boundaries](.agents/rules/architecture-boundaries.md). Apps (`web`, `api`, `worker`) are conventional, thin composition roots that follow industry convention; all product logic, tables, workflows, activities and screens live in `packages/` in the standard internal shape; `apps/worker` is a generic, faceless, bounded, configurable execution host that never owns business work. No reinvented wheels, no speculative abstraction, no empty scaffolding, no logic in apps. Load the rule **before** deciding where code lives, creating a folder, package or dependency, or adding anything to an app. A violation is a High finding. **How code looks once placed:** [code quality](.agents/rules/code-quality.md) (TypeScript, tests, dependencies, convention tiers) plus only the stack file matching the work: [web](.agents/rules/stack-web.md) (Next.js, React, UI, styling, client state), [data](.agents/rules/stack-data.md) (PostgreSQL, Drizzle, migrations, Redis) or [server](.agents/rules/stack-server.md) (Nest, HTTP, authorization, async, SDKs, Temporal, config, observability).

## Finding severity and blocking

Compatibility route: [review policy](.agents/rules/review-policy.md#finding-severity-and-blocking) owns the full policy.

## Investigation depth

Compatibility route: [review policy](.agents/rules/review-policy.md#investigation-depth).

## Dependency readiness is not a planner blocker

Compatibility route: [work authority](.agents/rules/work-authority.md#dependency-readiness-is-not-a-planner-blocker).

## Submission shape

Compatibility route: [artifact standard](.agents/references/planning-artifact-quality.md#4-submission-scale-and-measurement).

## Engineering roles

Compatibility route: [work authority](.agents/rules/work-authority.md#engineering-roles).

## Design before packets (owner decision 2026-11-26)

Compatibility route: [design method](.agents/rules/target-driven-renewal.md) and [review policy](.agents/rules/review-policy.md#investigation-depth).

## Mandatory implementation boundary

Compatibility route: [work authority](.agents/rules/work-authority.md#selection-commission-and-permissions), [Git lifecycle](.agents/rules/git-lifecycle.md#mandatory-change-branch-policy) and [verification](.agents/rules/verification.md#construction-integration-and-qualification).
