# How we work | engineering lifecycle and agent handbook

This is the human and agent navigation map for the sequence of engineering work. [AGENTS.md](AGENTS.md) is the shared entrypoint; [work authority](.agents/rules/work-authority.md), [review policy](.agents/rules/review-policy.md) and [Git lifecycle](.agents/rules/git-lifecycle.md) own the respective shared policies; [repository structure](REPOSITORY-STRUCTURE.md) owns placement and retention; [engineering tour](ENGINEERING.md) explains the system. Follow detailed standards by decision point, not as universal preload.

**Principle:** agree what must be true, ratify consequential new contracts, inspect real source, implement the smallest sufficient working outcome, verify and retire temporary work. The [compact direct route](.agents/rules/review-policy.md#investigation-depth) is the default for newly commissioned settled work. Proposed, selected, implemented and proven are distinct. Design, planning, documentation and review exist to accelerate correct, safe and maintainable software. [AGENTS.md](AGENTS.md) owns that principle; [review policy](.agents/rules/review-policy.md) owns finding severity and investigation depth. [Progressive resolution](.agents/rules/target-driven-renewal.md#progressive-resolution) selects the next sufficient evolution, implements it, and learns. Do not wait for a comprehensive final architecture.

## Dependency readiness is not a planner blocker

Follow [the shared readiness rule](.agents/rules/work-authority.md#dependency-readiness-is-not-a-planner-blocker): frozen prerequisites can gate execution without reopening settled architecture. Commission and live permissions are separate from readiness. Return changed material assumptions to the planner.

## 1. Five-minute map

```mermaid
flowchart TD
  Intent["Goal / request"] --> Classify["Classify work; group into Undertaking if useful"]
  Classify --> Depth{"What confidence is actually missing?"}
  Depth -->|Settled contract| Plan["Inspect source; choose bounded outcome and proof"]
  Depth -->|Evolutionary subsystem| Evo["Proportionate design and review of consequential boundaries"]
  Depth -->|Material new architecture| Design["Deep design, specimens, experiments"]
  Design --> Defense{"Self-defense and committee: no open Critical or High?"}
  Defense -->|No| Design
  Defense -->|Yes| Owner{"Owner accepts the affected scope?"}
  Owner -->|No| Hold["Keep the affected scope Proposed"]
  Owner -->|Yes| Canon["Promote accepted guarantees to canonical owners"]
  Canon --> Route{"Implementation needed?"}
  Evo --> Route
  Route -->|No| Other["Record decision, evidence or operational receipt"]
  Route -->|Yes| Plan
  Plan --> Exec{"Direct, delegated or hybrid?"}
  Exec -->|Delegated| Ready{"No open Critical or High, and commissioned?"}
  Ready -->|Affected scope blocked| Hold
  Ready -->|Eligible scope| Work["Dedicated Change branch and bounded tasks"]
  Exec -->|Compact direct; commissioned| Work
  Work --> Focus["Focused checks and committed implementation"]
  Focus --> DiffReview["Compact direct: independent diff review; otherwise assigned acceptance"]
  DiffReview --> Accept{"Required acceptance passes?"}
  Accept -->|Heavy proof pending| Heavy["Acceptance lead + owner"]
  Heavy --> Accept
  Accept -->|Implementation defect| Work
  Accept -->|Design defect| Depth
  Accept -->|Yes| Close["Reconcile, integrate to recorded target, retire"]
```

An Undertaking is optional and does not imply a separate integration branch. Settled-contract fixes and ordinary features within accepted architecture default to one compact Change and direct investigation/implementation; no Design dossier, separate readiness committee or manufactured rewrite of canonical docs. Evolutionary work does not take the material-architecture ceremony merely because it touches infrastructure. A blocked scope does not stop unrelated eligible work. Pure evaluation or operational work follows its own evidence/Task route.

### Roles and read budgets

| Role                       | Responsibility and route                                                                                                                                                                                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| All agents                 | [AGENTS](AGENTS.md), actual branch/HEAD, [QUEUE](work/QUEUE.md), relevant owners                                                                                                                                                                                                                    |
| Designer/planner           | [Design method](.agents/rules/target-driven-renewal.md), [planner investigation](.agents/references/planner-investigation-standard.md); settle expensive decisions. Client adapters only when that client is selected                                                                               |
| Implementation coordinator | Selected CHANGE + TASKS index, [parent procedure](.agents/references/bounded-parent-orchestration.md); one commissioned Change                                                                                                                                                                      |
| Implementation task        | One T-ID, exact anchors, [task format](.agents/references/task-execution-standard.md) when used; focused edit and checks. Without native subagents, the same card is a bounded direct execution path                                                                                                |
| Independent reviewer       | [Design committee](.agents/rules/target-driven-renewal.md#mandatory-independent-design-committee) when the depth requires it, or [packet readiness](.agents/references/packet-readiness-review.md); [severity](.agents/rules/review-policy.md#finding-severity-and-blocking); no self-certification |
| Acceptance lead            | Acceptance lead and owner for substantial proof; exact tested revision, actual result and limitations                                                                                                                                                                                               |

### Example: three-lane coordination

One currently used owner workflow (2026-12-06) keeps three screens/lanes active. It is a practical example, not a required UI, client, vendor, model or staffing arrangement. The repository and exact evidence remain the source of truth; [work authority](.agents/rules/work-authority.md) defines roles and permissions.

| Lane                                       | Example arrangement                                                                                          | Accountability                                                                                                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overall engineering supervision (screen 1) | Owner + ChatGPT supervisor                                                                                   | Product/architecture decisions, portfolio sequencing, cross-lane dependencies, policy and delivery health                                                                  |
| Current construction batch (screen 2)      | ChatGPT supervisor/planner/reviewer + repository-side Claude Code coordinator                                | Source-grounded packets, independent reviews where qualified, authorized construction, native checks, receipts, guarded integration and timely release of eligible Changes |
| Next design batch (screen 3)               | ChatGPT architecture supervisor/challenger/reviewer + repository-side Claude Code central design coordinator | Research, experiments, shared-contract convergence, independent defense, scoped ratification and implementation-ready handoff                                              |

Before central design convergence, use separate dedicated design investigation chats (in this example ChatGPT) to establish individual foundations. When independent investigations reach genuine shared-contract boundaries, hand their current dossiers, decisions, evidence and outstanding seams to the central design coordinator for batch reconciliation. The construction lane can execute an earlier authorized batch while the design lane prepares the next one; the overall lane resolves actual conflicts and owner decisions. Do not serialize independent work merely because it belongs to a later batch. Preserve exclusive write ownership, integration ordering and independent review identity: a supervisor who authored a candidate cannot certify its own work, and a repository-side coordinator may obtain independent reviews rather than review its own implementation as if independent. Use a fresh independent context where needed. Choose the execution tools and model routing for the assignment, not from this example.

Every lane and every bounded agent applies [active lifecycle ownership and continuous orientation](.agents/references/planner-investigation-standard.md#active-lifecycle-ownership). The supervisors are expected to identify stalls, diminishing returns, actual blockers and the next useful milestone proactively, not wait for the owner to notice. Repository-side agents maintain the truthful scoped state, consume decisions and receipts, and continue authorized steps; read-only supervisors deliver complete executable handoffs. Transfer actual branch/revision, relevant decisions, proof and limits, current blockers and next authorized action using existing Change/Design records and concise receipts, not duplicated status ledgers. Prefer one substantive review and focused confirmation for each stage, with more only for material reasons under [review policy](.agents/rules/review-policy.md#finding-severity-and-blocking). Escalate genuine owner decisions and permissions, not routine progress. Decision quality comes first; delivery speed comes next.

## 2. What kind of work is this?

| Desired output                                       | Unit and home                                                        | Exit                                                   |
| ---------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------ |
| Coordinated transformation                           | [Undertaking](work/undertakings/README.md)                           | Accepted integrated outcome; retire dossier            |
| Unsettled architecture/product decision              | [Design](work/designs/README.md)                                     | Defend, ratify, promote or defer/retire                |
| Lasting executable or substantive normative-doc diff | [Change](work/changes/README.md)                                     | Required proof, reconciliation and integration         |
| Independent operation with no planned lasting diff   | [Task](work/tasks/README.md)                                         | Actual operation receipt                               |
| Small assignment inside a Change                     | T-ID in TASKS.md                                                     | Child receipt, parent owns closure                     |
| Unknown fact or hypothesis                           | Investigation/experiment in appropriate Design, research or evidence | Actual finding, limitations and decision if applicable |

Classify by result, not verbs. "Test the Storyteller" may mean add a maintained assertion (Change), run an existing check (Task or acceptance), or discover a cause (investigation). A small link correction or read-only inspection needs no manufactured packet. [Work taxonomy](work/WORK-TAXONOMY.md) and [repository geography](REPOSITORY-STRUCTURE.md) own details.

[QUEUE](work/QUEUE.md) is the sole global selection. Named owner commission can authorize independent concurrent Changes; catalogs, Ready status and roadmap proximity cannot. Separate spend, production, destructive and resource permissions remain required.

## 3. Undertaking: group a real transformation

Use for a finite observable outcome spanning several Design–implementation cycles or related focused work. Create technical UNDERTAKING.md and required human-first OVERVIEW.md under `work/undertakings/open/<slug>/` from [template](work/undertakings/OVERVIEW-TEMPLATE.md), link both and catalog. Record included/excluded work, entry baseline, dependencies, acceptance, actual target and flexible constituent Design map. Candidate investigations can be kept as selectable backlog stubs; owner selection and fresh investigation precede open Design work. Adapt the roadmap as evidence emerges without adding approvals or reviving obsolete work. Main is the outcome target by default; use the normal [Design/Change Git lifecycle](.agents/rules/git-lifecycle.md), not an implicit Undertaking branch.

Read both at planner cold start. At kickoff, meaningful joins, changes to scope/risk or next wave, and before closure, reconcile overview against actual receipts, STATUS and technical ledger. Maintain 5%-rounded overall and major-track completion/remaining estimates, uncertainty, reasons and visual human-readable summary. These estimate effort/risk, not packet count. The custodian serializes edits; the planner shares progress and the link at meaningful milestones.

When the selected integrated outcome passes, provide final before/after overview, reconcile, archive the dossier, record its dated ledger disposition and repair links. A superseded or abandoned programme closes with an honest disposition, immutable provenance and residual owners, not a PASS. Merge/retire a separate authorized integration branch only if it exists and is safely reconciled. No extra program merge for work already joined main. [Undertaking lifecycle](work/undertakings/README.md).

## 4. Design first; documentation before implementation

Choose [investigation depth](.agents/rules/review-policy.md#investigation-depth) from risk, novelty, uncertainty, blast radius and cost of failure. Focused work under settled contracts cites the accepted contract and proceeds to a compact Change or direct implementation. Evolutionary subsystem work investigates the affected subsystem, preserves relevant behavior and uses proportionate review of consequential boundaries. Material new architecture follows the [adaptive workshop](.agents/rules/target-driven-renewal.md): posture, real source and upstream research, alternatives, specimens, feasible proof, self-defense and an independent committee on the exact candidate.

The design freezes the current evolution and its integration boundaries. Safely excluded later capabilities are not missing proof. Apply [submission quality](.agents/references/planner-investigation-standard.md#packet-files-and-submission-scale) through the severity policy. Only Critical and High findings block the affected scope. The reviewer delivers a SHA-bound verdict; the reviewing session or the local custodian persists it, and promotion waits until that verdict is in the repository and matched to the reviewed candidate. Passed defense plus separate owner acceptance permits promotion of the selected scope. Indispensable missing evidence gates the affected scope. No packet wave as a substitute for an unresolved material architecture. Medium and Low findings do not start another design iteration.

Every design starts from requirements, not from the existing implementation: read the affected requirement sets, state the target set, design the simplest sufficient mechanism for it, then plan the move from what exists ([design method](.agents/rules/target-driven-renewal.md#governing-rule)). [Product docs](docs/product/README.md) own intent; [technical docs](docs/technical/README.md) own system-wide and cross-package guarantees (including authority, identity, transactions, retry/failure and compatibility); each package's [requirement set](REPOSITORY-STRUCTURE.md#where-requirements-live) owns its local requirements. Source, tests, STATUS and evidence show realization. Promote newly accepted behavior/architecture to canonical owners before commissioning implementation. Existing accepted small-fix contracts need only citation. Reconcile realized claims after code and proof; no premature implemented claim or silent product rewrite to match code.

[Documentation ownership](docs/README.md) · [reconciliation](.agents/skills/documentation-reconciliation/SKILL.md).

## 5. Plan Changes for genuine parallel execution

The planner prepares the complete authorized batch: independently useful outcomes, frozen common contracts, dependency order, disjoint write and resource ownership, and join proof. Release each Change when it is independently ready. Do not wait for an unrelated Change, and do not move current-sprint work to backlog because it cannot be dispatched today. Prefer real parallelism across separate authorized Change parents; serialize shared migrations, package exports, lockfiles, canonical headings, clusters and data. Do not split atomic safety boundaries or manufacture concurrency. An owner commission of a named batch authorizes eligible Changes to proceed without a fresh confirmation at each routine checkpoint.

```mermaid
flowchart TD
  S["Accepted Design / shared contracts"] --> A["Change A"]
  S --> B["Change B"]
  A --> C["Dependent Change C"]
  B --> C
  C --> J["Accepted integrated outcome"]
```

Map a Design's Change dependency graph before writing its task cards. Record the operational edges in that Design's group README under `work/changes/open/<design-slug>/`. Each commissioned Change joins through the serialized lifecycle in [Git lifecycle](.agents/rules/git-lifecycle.md#mandatory-change-branch-policy). [Parallel scheduling standard](.agents/references/planner-investigation-standard.md#dependencies-and-parallel-dispatch) owns the relationship rules and isolation checks.

## 6. After design convergence: cheap execution

After the selected evolution has converged, choose direct planner work, delegated implementation or a hybrid by actual access, scope, cost and proof needs. All routes retain Git ownership, permission and acceptance. No client is compulsory. Batch necessary owner-terminal checks; no hidden manual prerequisites or invented execution results.

For delegation, apply [source investigation](.agents/references/planner-investigation-standard.md), [packet construction](.agents/references/planner-investigation-standard.md#the-mechanism-map), [task format](.agents/references/task-execution-standard.md), then [independent readiness](.agents/references/packet-readiness-review.md). One Change prefers one measurable outcome, normally 5–10 minutes of active implementation and 1–5 tasks. Seven actual assignments is a strong default, with the narrow exception in [artifact standard](.agents/references/planner-investigation-standard.md#packet-files-and-submission-scale). [Submission standard](.agents/references/planner-investigation-standard.md#packet-files-and-submission-scale) owns folder roles, scale signals and mandatory context. Tiny work needs no empty companions. Repartition work whose size prevents reliable execution. Do not delegate missing architecture, and do not split a coherent bounded Change merely to satisfy a count.

A ready packet supplies selected algorithm, authority, exact source owners, prerequisites, task-specific anchors, the assigned proof boundary and its owner. A construction task may name no executable check. Ready is not commission.

**Owner decisions are presentations, not checkboxes.** At architecture ratification, implementation commission and required source/final acceptance or integration decisions, use the [visual owner briefing](.agents/references/owner-decision-briefing.md). Show the before/after behavior and file/folder map, scope and scale, alternatives, actual evidence, remaining risks and what approval authorizes. No extra approvals for already commissioned routine work.

## 7. Git: design implementation branch, then one temporary branch per Change

```text
main (trunk; design dossiers and packets normally live here)
  ├── implementation/<design-slug>   # or an existing grandfathered integration ref
  │     ├── change/<id>-<slug>       # joins back only to that design branch
  │     └── change/<other-id>-<slug>
  └── change/<standalone-id>-<slug>  # a Change with no commissioned Design joins main
```

Verify the recorded target and HEAD. A commissioned Design gets its implementation branch from the main revision that contains the accepted design; that commission includes creating the recorded branch. Constituent Changes use linked worktrees and join that branch with an ordinary merge. They do not join main. Standalone Changes keep the direct route and its established squash join. Never switch the primary checkout, discard existing work, or create a branch per task. The Change coordinator commits, joins under the target lock, verifies the new SHA, and retires only a clean integrated worktree. In-flight branches stay. Exact guard, join, retirement and cleanup rules: [Git lifecycle](.agents/rules/git-lifecycle.md#mandatory-change-branch-policy) · [commit rule](.agents/rules/git-commits.md).

## 8. Delegated execution: coordinator, bounded tasks, real receipts

The coordinator reads the selected front door and index, verifies branch and prerequisites, and carries the commissioned Change through implementation, its assigned checks, commit, Change-level join, and clean retirement. With native subagents, every independently ready task runs in parallel within the client cap, and tests and checks are batched at the end. Without them, the coordinator executes that same bounded task directly. The task reads its card and exact anchors, implements the decided change, runs only the checks that card assigns, and reports an actual receipt. A construction task may report a source diff and no test. No broad survey, unassigned test campaign, nested swarms or auto-next Change. A finished task is not the end of a commission whose join is still safe.

Local mechanical diagnosis is allowed; material source/authority contradiction returns to planner with exact symbol, failed assumption and reproducer. Parent owns review, staged paths, commits and acceptance handoff. No full-suite run per child. [Parent procedure](.agents/references/bounded-parent-orchestration.md) owns checkpoints, retries and receipts.

## 9. Verification, review and the next loop

At each bounded checkpoint: inspect changed files, run the checks assigned to that boundary, confirm source and branch custody, and document **what actually ran**. [Staged verification](.agents/rules/verification.md) decides whether that boundary is construction, an intermediate seam or qualification. Security, transaction correctness, privacy, idempotency and financial fences stay mandatory for the accepted evolution and for any exposed supported behavior. For a material Design use the frozen [acceptance matrix](.agents/rules/target-driven-renewal.md#design-verification-with-the-system), recording which proof is required before the Change join, main source checkpoint, consumer dependency release and final acceptance/exposure, with the actual evidence tier, result, tested revision and outstanding limits. Distinguish NOT RUN from FAIL, source inspection from a test result, and inherited baseline failures from regressions.

**Integration versus outcome closure:** source completion, Change-level gate, isolated source join, coherent main source checkpoint, downstream dependency release, final joint acceptance and operational exposure are separate. During preproduction, prefer frequent checkpoints with sufficient confidence and concurrent owned qualification; increase the integration gate with real production exposure, protected data and compatibility obligations. A red test is not a blanket hold: assess what it actually establishes and which boundary needs that evidence. See [Git closure](.agents/rules/git-lifecycle.md#change-level-closure-and-design-integration) for exact archive, worktree and target semantics and [proof policy](.agents/rules/verification.md#change-closure-and-design-proof) for proof scheduling. A source join is not runtime certification.

If essential safety, functional and affected compatibility gates pass, a specifically owner-accepted deferral of extended assurance may permit integration while its unresolved proof remains visible in the open Change or a linked, owned follow-up. Record the integrated SHA, exact deferred scenario, rationale, risk, next proof and owner; do not mark unverified claims PASS or the unresolved outcome Done. Known Critical or High defects, failed required safety gates, or missing indispensable safety or correctness evidence block the affected integration. Deferred Medium and Low assurance does not. New concrete findings may reopen a gate when their consequence is Critical or High; do not add ornamental checks after the agreed acceptance passes. No deferral grants live mutation permission. Integrating individual Changes does not certify the whole system.

At a full Change close: demonstrate its accepted Goal; reconcile the Change's product/technical/code/related ledgers; update canonical docs as needed; reconcile actual changed demonstrated capability/proof limits in `STATUS.md` and evidence without overstating implementation, through the [shared-file custodian](.agents/rules/git-lifecycle.md#shared-work-management-file-custody); run applicable link/maintenance/close guards; archive and record the terminal disposition; integrate into the reference branch. **For Changes inside an Undertaking, the integration custodian also refreshes its `OVERVIEW.md` and checks/updates its required rough percentages when the completed outcome materially changes the human big picture; otherwise records that it remains accurate.** A passing subagent task alone is **not** a completed Change.

**Compact direct work uses one independent actual-diff/evidence review before join;** reuse required acceptance review rather than duplicating it. For the existing formal route, independent implementation-diff review beyond required acceptance is normally post-merge. Precommission design defense and packet readiness remain mandatory where applicable. A full Change commission authorizes its coordinator to complete the assigned checks and inspect the focused diff; reconcile and integrate when that Change's own gate passes. Heavy acceptance stays with the acceptance lead and owner and is required at the boundary that owns it, which may be a later qualification Change or the design-level closure. Outside the compact direct route and required acceptance, an additional owner-selected pre-merge review is exceptional. Failed indispensable negative tests, credible unresolved material authorization/financial/data integrity issues and unsafe Git/resource operations still stop the affected integration or dependency release; a diagnosed nonblocking test defect may remain in an owned qualification Change under the source checkpoint criteria. The planner or independent reviewer reviews source and evidence when that adds judgment: challenge what could fail, audit interfaces, permissions and acceptance holes, and create a new bounded Change for a genuine persistent fix or revise remaining tasks. Do not force the implementation agent to repeat that audit. A review result is not a permission grant or a claim of passed live tests.

**Standalone operational Tasks** handle genuinely independent verification, approved one-off migrations, environment acceptance, cleanup/housekeeping runs or scheduled experiments where the outcome is an _action receipt_ rather than persistent new code/docs. If a missing runner or permanent repair is needed, create a separate Change. [Tasks standard](work/tasks/README.md) · [Task workflow](.agents/skills/task-workflow/SKILL.md).

## 10. Maintenance, audits and retirement

[Repository structure](REPOSITORY-STRUCTURE.md#6-housekeeping-procedure-by-zone) owns triage and promotion/deletion gates. Active Designs and Changes have real owners/outcomes; deferred worthwhile work has a trigger; terminal artifacts move to archive after actual reconciliation. Promote accepted meaning, preserve unique evidence, full-SHA/path ledger and repair links. Seven-day archive review is not deletion authorization. Undertakings require final human overview and acceptance.

At a qualification boundary, a join to main, or when the packet assigns it, inspect craftsmanship and run `pnpm repo:footprint --base <actual-integration-branch>`. A construction join on an isolated design branch inspects the diff and does not run that repository audit by habit. Review repository hotspots roughly every two weeks during heavy development and before Undertaking integration. Warnings trigger source investigation, not automatic refactoring. [Code quality](.agents/rules/code-quality.md) owns details. [Documentation navigation](.agents/references/documentation-navigation-standard.md) and [maintenance](.agents/references/repository-maintenance.md) own checks; graph-clean does not mean semantically correct. No background automation implied.

Read-only triage or trivial safe correction needs no new packet. Reusable tooling or substantial maintained repairs are Changes; independent no-diff operations may be Tasks. Never tidy by deleting unique history, weakening proof or falsifying Done.

## 11. Quick start by intent

| You want to...                               | Begin with                                                                                                                                                             |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Start a major new program**                | [Undertakings](work/undertakings/README.md) → required `OVERVIEW.md` + `UNDERTAKING.md` → [Designs](work/designs/README.md) as needed                                  |
| **Explore a product/architecture idea**      | [Designs](work/designs/README.md) and current [product/technical wiki](docs/README.md)                                                                                 |
| **Plan implementation**                      | [Planner standard](.agents/references/planner-investigation-standard.md) → [Change workflow](.agents/skills/change-workflow/SKILL.md)                                  |
| **Commission implementation**                | [QUEUE](work/QUEUE.md) or explicit commission → selected `CHANGE.md` + `TASKS.md` → [branch + dispatcher protocol](.agents/references/bounded-parent-orchestration.md) |
| **Run independent verification/maintenance** | [standalone Task](work/tasks/README.md), only if separately tracked                                                                                                    |
| **Review/audit implementation**              | [STATUS](STATUS.md), changed source/tests and dated evidence, then amend/create Change as warranted                                                                    |
| **Audit/clean the wiki or backlog**          | [docs router](docs/README.md), [work taxonomy](work/WORK-TAXONOMY.md), [retirement rules](work/changes/archive/README.md)                                              |
| **Understand why this system exists**        | [Engineering System Tour](ENGINEERING.md)                                                                                                                              |
