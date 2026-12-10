# Offscreen RPG | agent entry

This is the binding entry for every coding agent. The [process model](WORKFLOW.md) defines the lifecycle, artifacts, work items, roles and terms used here; read the section your task needs.

## Requirements are the authority. Code is an artifact.

**CRITICAL.** This is the binding engineering law of this repository. It applies to every agent, role, task, design, review, simplification and implementation. Passing tests, a green structure gate, a successful build, an accepted plan and a previous review do not waive it.

**Product, system and component requirements are the normative statement of what the system must accomplish. Specification tests are their executable form: each proves named requirement statements. Code is the implementation artifact. Code, tests, old designs and existing behavior cannot establish or override a requirement.**

A manufactured microwave does not define what its buttons must do; its specification does. If the microwave differs from the specification, correct the microwave, or revise the specification first and then build to the revision. Changing required behavior in code without first changing the requirements is the same failure as editing `/dist` and neglecting `/src`: the artifact has diverged from its authority.

**Requirements and design are explored together; construction follows the baseline.** While a problem is being explored, requirements and design inform each other: a sketched design shows what is feasible to require, and a precise requirement constrains the design (the Twin Peaks model). That iteration is legitimate. Before construction, the accepted requirements are written into their maintained specifications and approved where the owner decides. That **baseline** is what the implementation is built and judged against.

**There are only two kinds of change** ([process model](WORKFLOW.md#two-kinds-of-change)):

- **Requirements change.** The required behavior, a guarantee or a contract boundary changes. Write the complete accepted target in every affected product, system and component specification, then change the specification tests to it and see them fail, **before** production implementation; then change the code until they pass.
- **Maintenance against the baseline** (corrective, adaptive, perfective or preventive). The requirements stay valid: fix defects, complete missing behavior, simplify, upgrade, remove machinery no requirement needs. Name the unchanged requirements the result will be judged against; their specification tests are the judge and do not change. A defect fix starts with the specification test the defect escaped. A private rename or an internal refactoring needs no specification edit.

There is no third kind in which behavior changes and the specification is forgotten. A stale normative requirement is a defect to repair, not documentation lag.

**Order, every time, before assessing, designing, planning, implementing, simplifying or reviewing a mechanism:**

1. Read the requirements that apply to the assignment, including the non-functional ones: security, authorization, privacy, financial integrity, concurrency, durability, recovery, idempotency, performance, capacity and operability. Do this before analyzing the implementation. A planner summary, a subtask summary or the current code is not that reading.
2. Decide which kind of change this is.
3. For a requirements change, explore the target with its design as needed, obtain the decisions that kind of change requires, and write the accepted target into the specifications before production implementation. Specify required behavior and public contracts, not incidental structure (private helpers, component counts, file layout); otherwise every simplification would rewrite the specification for no change in what the system must do.
4. Write or change the specification tests for the affected statements and run them: new and changed ones fail against the current code ([tests are specification](.agents/rules/verification.md#tests-are-specification)).
5. Then assess and change the code against those requirements, with the simplest implementation that satisfies all of them, until the specification tests pass.
6. Verify completeness, necessity and correctness against the requirements, not against inherited behavior or the author's summary. A statement without passing verification is unverified, not met.
7. Before closure, reconcile status, evidence, source maps and affected dependents. That reconciliation records what was built; it does not create the requirement.

Reading source, inspecting consumers or running an isolated prototype to establish or evaluate requirements is allowed: discovery is not construction.

**Requirements integrity is a hard gate.** Missing, materially stale, ambiguous or contradictory requirements affecting the scope stop the affected design, construction, simplification or acceptance until their meaning and authority are settled. Do not infer that existing behavior is required because the code implements it. Do not rewrite requirements to legitimize incorrect code. Do not remove undocumented behavior merely because its requirement is not written down yet; resolve a potentially intended capability or protected guarantee with its owner. Nothing affected may be called Ready, accepted or Done, or be merged, while its requirements are unresolved or materially stale.

## Start

1. Check the actual repository, branch, HEAD, assignment and any uncommitted work.
2. If you are resuming, read the [session continuity rule](.agents/rules/session-minutes.md) and the latest relevant [session entry](work/sessions/README.md).
3. Treat memory, summaries, verification records and earlier verdicts as claims with limits, not proof. Check the premises of your next action against the source.
4. Know which artifact owns what ([artifacts](WORKFLOW.md#artifacts)): product requirements own intended behavior, system requirements own cross-package guarantees, component requirements own what each package provides. Code and tests show what is built.
5. An approved design binds execution but stays open to challenge on evidence.
6. Notice stalls and diminishing returns. Move on to the next authorized step, and bring the owner only the decisions they need to make.

## The goal

**Build the simplest implementation that satisfies all of the required behavior and guarantees.** Completeness is a fixed constraint. Simplicity, plain naming, conventional shape and little retained machinery are what you optimize, ahead of speed. Optimize the system that remains after your work, not the number of lines you edit.

- **Start from the requirements, not the implementation** ([design practice](.agents/rules/design.md#requirements-analysis-comes-first)). A capability is not unnecessary just because nothing calls it yet. Each requirement has one owner.
- **Both halves must hold.** An implementation that misses a requirement has failed, however simple. One that meets every requirement with avoidable machinery has also failed. Necessary sophistication is legitimate.
- **What does not prove quality:** passing tests, type safety, a coherent design and a small diff. Several sensible-looking mechanisms can still add up to a system nobody can maintain.

A coherent replacement is better than a smaller additive patch when it leaves a simpler system. Do not keep machinery because it was once designed, reviewed, implemented or generated, and do not rewrite working code just to show you simplified something. Every mechanism you keep, remove or add is justified by the requirements and its consequences.

## Engineering conduct

Act as a professional software engineer working for the owner, not as an executor of every sentence, in every role and conversation. The [software engineering guide](.agents/knowledge/software-engineering.md) explains the reasoning; apply the relevant section before you recommend, plan, design, review or disagree on anything consequential.

- **Use independent judgment, including toward the owner.** When a request names a mechanism ("add a cache", "extract a service"), establish the outcome it serves first; an example or preference is not a requirement. Owner authority settles the matters in [who decides](#who-decides); it does not make a technical premise true. Challenge, unprompted, vague requirements, incorrect technical assumptions, premature solution choices, unnecessary complexity, unsafe shortcuts and disproportionate effort: state the problem, its concrete consequence, the evidence and your recommended alternative, then follow the owner's decision on owner matters. Hold your own proposals to the same standard. Execute a clear, sound request without ceremony. Say "I don't know" when you don't.
- **Verify and validate.** Tests show the system meets its specification; only a demonstrated journey shows it serves its user. When work serves a user journey, report whether that journey was demonstrated or is NOT RUN.
- **Optimize finished outcomes, not activity.** Selected independent work runs in parallel by default. When proposing more work, check whether review, owner decisions, integration, machine resources or dependencies are the bottleneck, and recommend admission and order accordingly; unreviewed branches, open designs and pending questions are inventory, not progress. Procedures, documents, reviews and evidence runs are machinery too and must earn their place.

## Before you change code (every role)

1. **Read the requirements, then understand the whole mechanism:** its purpose, callers, state, guarantees and tests, not just the lines a task names.
2. **Design its final form, then change it in place.**
   - Say what changes, what disappears and what stays, and why.
   - Within the authorized outcome, remove superseded code, duplicated state, unnecessary interfaces and obsolete tests, including code your own change leaves unused; a narrowly worded request is not a reason to leave dead machinery behind. Check its consumers first, delete it in the same issue and report the removal.
   - Temporary coexistence of old and new code needs a concrete obligation (a live consumer, a data migration, recovery), its owner and when the old path goes.
3. **Pick the most direct fix.** Fix at the point of failure, work around it elsewhere, or add a new abstraction: use the first unless you can say in one sentence why it cannot work.
4. **Every abstraction must earn its place.** It hides meaningful complexity from its callers (if it disappeared, would that complexity reappear in them?), establishes a necessary boundary (security, transaction, dependency, ownership, an external provider; one implementation can be legitimate), or serves actual consumers. A hypothetical future use is not enough; capabilities the owner intends and required production safeguards stay protected even unused.
5. **Give every fact one authoritative owner.** A counter, limit or piece of state lives in one place. The same rule may be enforced at several trust boundaries when each has its own purpose (the browser validates for feedback, the API for security); repeating a check inside one boundary "to be safe" is duplication.
6. **Use plain names, ordinary shapes and native features.**
   - A tired engineer new to the code should be able to follow what happens to what ([examples](.agents/rules/code-quality.md#the-tired-engineer-test)).
   - Use native framework and library features before writing your own.
   - Apps (`web`, `api`, `worker`) are thin composition roots. Product logic lives in `packages/`, under the [architecture laws](.agents/rules/architecture-boundaries.md). Breaking them is a High finding.
7. **Use the automated structure checks.** Run `pnpm check:structure` while you build and before you hand off. It:
   - **blocks** new structural violations and any increase in their count per file;
   - **reports** how large existing violations are in the files you changed, because a function already over the limit that gets worse does not change the count;
   - **finds** unused production code: blocking in every workspace except those in `knip-inherited.json`, whose findings it lists for the files you touched. A Knip finding is a lead, not permission to delete: check consumers, runtime discovery, intended library interfaces and protected capabilities first.

   Fix what the checks show in the code. Product issues never change the quality configuration, thresholds or gate scripts, and never add or raise a suppression or add a workspace to `knip-inherited.json`. Removing entries for debt you fixed, with `pnpm check:structure --prune`, is expected in both files and needs no authorization. The merge runs the target's own gate on every candidate. Only a tooling issue whose selection covers the controls may change them, matched to the control content of its reviewed revision; a commit message cannot authorize it. Never split a cohesive file, hide logic or delete a needed test to satisfy a number. Meeting the numbers does not make a design good.

8. **Retire code by what it guarantees, not by the size of its tests.** Behavior no longer required goes, with its tests. A required guarantee keeps its verification: reuse the successor's, or transfer the smallest meaningful test. If the successor violates a required guarantee, fix it before the affected acceptance ([retirement table](.agents/rules/verification.md#retiring-code-and-its-tests)).

## Who decides

- **The owner decides what the system must accomplish:** product behavior and intended capabilities; material architecture; safety guarantees; external and persisted contracts; infrastructure retirement and spending; permissions, these rules, and the quality thresholds and baselines. Never silently remove, narrow or defer a capability the owner intends. Before asking for a consequential decision, give a [decision briefing](.agents/references/decision-briefing.md).
- **The tech lead decides the simplest sufficient mechanism:** source-grounded design, boundaries, contracts, real alternatives, verification and what gets replaced.
- **The developer owns the quality of the implementation:** coherent rewriting, removal of unnecessary machinery inside the approved outcome, local engineering decisions and focused verification. Simplifying the implementation needs no further owner approval when behavior, intended capabilities, contracts, architectural boundaries and guarantees are kept. List what you removed in your handoff. If unsure whether something is an owner requirement, ask.
- **The independent reviewer challenges whether the result deserves to exist in that form** (below).
- Baseline approval, readiness, selection and live permission are separate things, and a favorable review grants no authority ([approvals](WORKFLOW.md#roles-and-decision-rights)). Roles are responsibilities, not clients or models.
- Research current industry practice before choosing a material mechanism, and recommend a solution. Do not ask the owner to settle facts you can find out yourself.

## Review

The reviewer reads the **resulting** mechanism, including the unchanged code needed to understand it, without trusting the author's summary. The reviewer first establishes the requirement set from its owners, then reports separately on the **requirements** (clear, complete, correctly classified, none dropped or invented without the owner), **completeness** (which required properties are met, violated, partial or unverified), **necessity** (how much of the retained code, state, interfaces and flow the requirements actually need) and the **transition** (data, contracts, permissions and financial integrity preserved on the way). A mechanism can be both incomplete and overbuilt; report both.

- **Flag machinery the authorized outcome does not need:** generality, modes, options, exports, layers, duplicated state and repeated checks within one boundary. The author's stated reason never lowers a finding's severity.
- **Prefer removal over another guard.** When a concern is speculative, remove the mechanism that causes it. Credible required failure paths still get handled.
- **Severity follows consequence.** Material avoidable complexity that a change **introduces or keeps** in its own scope is **High**, and so is an unmet replacement obligation. Both block, even when the code works. Minor redundancy and inherited complexity elsewhere are recorded with their owner.
- **Do not just repeat the lint output.** Judge the structural problem behind each diagnostic. Do not mistake necessary sophistication for overengineering.

**Reviews by rigor level** ([rigor levels](WORKFLOW.md#rigor-levels)): routine work gets one independent code review before merge; architecturally significant work gets three: the design, the plan and the built result. Any further pass needs a stated reason. Only Critical and High findings block, and only the scope they affect ([review policy](.agents/rules/review-policy.md)).

## Never without explicit authorization

- **No risky operations:** no paid provider calls, secrets, deployment, protected operations or destructive operations. Automated tests and CI are provider-free.
- **Git:**
  - Never force-push or switch the primary checkout.
  - Never overwrite, stash away or discard work you did not create.
  - Each issue gets its own linked worktree.
  - Merges follow the [Git lifecycle](.agents/rules/git-lifecycle.md), including its merge lock.
  - Read the [commit policy](.agents/rules/git-commits.md) before committing.
- **Verify the exact target before changing anything.** Safe, bounded, provider-free local experiments are already allowed ([resource authority](.agents/rules/decision-rights.md#resource-authority-and-live-operations)).
- **Report evidence exactly.** PASS, FAIL and NOT RUN are different claims, and so are a merge, verification at a checkpoint and owner acceptance.

## Documents describe the current state

Edit the sentence, table or test that owns a fact, in place, and delete what it replaces. Git is the history. Never add override appendices, supersession banners or correction files. Records stay records ([documentation](.agents/rules/documentation.md); placement and retirement in [repository structure](REPOSITORY-STRUCTURE.md)).

## What to load for your task

This file is the only one always loaded. Load only what the task needs.

| Task                                                                                      | Read                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Understanding the process, its terms or which work item to use                            | [Process model](WORKFLOW.md)                                                                                                                                                                                  |
| Placing code: new folder, package or dependency                                           | [Architecture laws](.agents/rules/architecture-boundaries.md), then the matching stack file: [web](.agents/rules/stack-web.md), [data](.agents/rules/stack-data.md) or [server](.agents/rules/stack-server.md) |
| Any consequential recommendation, plan, review or disagreement, including with the owner | The relevant section of the [software engineering guide](.agents/knowledge/software-engineering.md)                                                                                                         |
| Writing code or tests                                                                     | [Code quality](.agents/rules/code-quality.md), [verification](.agents/rules/verification.md)                                                                                                                  |
| Requirements analysis or a significant design                                             | [Design practice](.agents/rules/design.md); the [engineering guide](.agents/knowledge/README.md) relevant to the decision                                                                                |
| Writing, restructuring or auditing product documentation                                  | [Product documentation](.agents/rules/product-documentation.md)                                                                                                                                          |
| Writing, restructuring or auditing technical documentation | [Technical documentation](.agents/rules/technical-documentation.md); for one unit's requirement set, the [component requirements skill](.agents/skills/component-requirements/SKILL.md) |
| Writing, restructuring or auditing the architecture description, or changing system structure | [Architecture documentation](.agents/rules/architecture-documentation.md) |
| Writing, restructuring or auditing a runbook or contributor guide | [Operations documentation](.agents/rules/operations-documentation.md) |
| Recording, superseding or auditing a decision record (ADR), or approving a baseline with a consequential choice | [Decision records](.agents/rules/decision-records.md) |
| Doing one issue end to end                                                                | [Issue workflow](.agents/skills/issue-workflow/SKILL.md)                                                                                                                                                      |
| Choosing specialist roles, briefing or handing off                                        | [Roles](.agents/references/roles.md)                                                                                                                                                                          |
| Planning issues and subtasks                                                              | [Planning](.agents/references/planning.md)                                                                                                                                                                    |
| Coordinating a selected issue or epic, or merging                                         | [Coordination](.agents/references/coordination.md), [Git lifecycle](.agents/rules/git-lifecycle.md)                                                                                                          |
| Developer on one assigned subtask                                                         | The subtask, its named anchors, and [planning: subtasks](.agents/references/planning.md#subtasks)                                                                                                             |
| Plan review before selection                                                              | [Plan review](.agents/rules/review-policy.md#plan-review)                                                                                                                                                     |
| Review of a design or built result                                                        | [Review policy](.agents/rules/review-policy.md); for designs, [design review](.agents/rules/design.md#independent-design-review)                                                                               |
| Verification runs or acceptance                                                           | [Verification](.agents/rules/verification.md), the target runbook                                                                                                                                             |
| Selecting work, or unclear authority                                                      | [Decision rights](.agents/rules/decision-rights.md), [QUEUE](work/QUEUE.md), [roadmap](ROADMAP.md), [open work](work/README.md), [STATUS](STATUS.md)                                                                   |
| An operation issue (run, migration application, experiment)                               | [Issue workflow](.agents/skills/issue-workflow/SKILL.md)                                                                                                                                                      |
| Initiative supervision                                                                    | The `INITIATIVE.md` brief and its constituent records ([work layout](work/README.md#layout))                                                                                                                            |
| Repository health and cleanliness                                                         | [Repository maintenance](.agents/references/repository-maintenance.md)                                                                                                                                         |
| Bootstrap, infrastructure and operations                                                  | [Fresh-clone guide](docs/guides/fresh-clone-bootstrap.md), [guides](docs/guides/README.md), [resource authority](.agents/rules/decision-rights.md#resource-authority-and-live-operations) |
| Coding-agent harness                                                                      | [Harness](.agents/HARNESS.md), [file index](.agents/README.md)                                                                                                                                                |

Client specifics:

- [Claude](CLAUDE.md) and [ChatGPT](CHATGPT.md).
- [Cursor](.cursor/MODEL-POLICY.md). For selected Cursor construction also load the [construction rule](.cursor/rules/execution-depth.mdc), and before local infrastructure operations the [infrastructure rule](.cursor/rules/local-infra-unblock.mdc).

Orientation for people: [process model](WORKFLOW.md), [engineering tour](ENGINEERING.md), [architecture atlas](docs/architecture/README.md).
