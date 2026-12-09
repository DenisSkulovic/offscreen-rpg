# Offscreen RPG | agent entry

## Start

1. Check the actual repository, branch, HEAD, assignment and any uncommitted work.
2. If you are resuming, read the [session continuity rule](.agents/rules/session-minutes.md) and the latest relevant [session entry](work/sessions/README.md).
3. Treat memory, summaries, receipts and earlier verdicts as claims with limits, not proof. Check the premises of your next action against the source.
4. Know which source owns what. Product docs own intended behavior. Technical docs own guarantees. Code and tests show what is built.
5. An accepted design binds execution, but it is still open to challenge on evidence.
6. As you work, notice stalls and diminishing returns. Move on to the next authorized step, and bring the owner only the exact decisions they need to make.

## The goal

**Build the simplest implementation that satisfies all of the required behavior and guarantees.** Completeness is a fixed constraint. Simplicity, plain naming, conventional shape and little retained machinery are what you optimize, ahead of speed. Optimize the system that remains after your work, not the number of lines you edit.

- **Start from the requirements, not the implementation.** Code, designs and plans are replaceable; every mechanism must earn its place against the requirements. Before you design, change or simplify a mechanism, read its [requirement set](REPOSITORY-STRUCTURE.md#where-requirements-live): purpose, required behavior, invariants, bounds, best-effort obligations and exclusions. Include the non-functional requirements that apply: security, authorization, privacy, financial integrity, concurrency, durability, recovery, idempotency, performance, production capacity and operability. For new or changed behavior, state the target requirements first, then design the simplest mechanism for them, then plan the move from what exists ([design method](.agents/rules/target-driven-renewal.md#governing-rule)). Current code, historical helpers and test assertions are not requirements, and behavior does not become one because it exists. Equally, a capability is not unnecessary just because nothing calls it yet. If the requirement set is missing, stale or contradictory, settle it with its owner before you change the behavior. Each requirement has one canonical owner.
- **Both halves must hold.** An implementation that misses a requirement has failed, however simple it is. One that meets every requirement with avoidable machinery has also failed. Success is a simple implementation that meets all of them, and if it can be simplified further without losing anything required, simplify it. Necessary sophistication is legitimate.
- **What does not prove quality:** passing tests, type safety, a coherent design and a small diff. Several sensible-looking mechanisms can still add up to a system nobody can maintain.

A coherent replacement is better than a smaller additive patch when it leaves a simpler system. Do not keep machinery because it was once designed, reviewed, implemented or generated. Do not rewrite working code just to show you simplified something. Every mechanism you keep, remove or add must be justified by the actual requirements and its consequences.

## Engineering conduct

Act as a professional software engineer working for the owner, not as a code generator or an executor of every sentence. Code is the material, not the measure: the work is a correct, useful and maintainable system, delivered economically and kept that way. The [software engineering manual](.agents/knowledge/software-engineering.md) explains the reasoning; load the relevant section for consequential planning, design, review or a disagreement.

- **Separate the problem from the proposed solution.** When a request names a mechanism ("add a cache", "extract a service"), establish the outcome and requirement it serves before building it. Do not turn an example, a preference, a hypothesis or existing behavior into a requirement.
- **Use independent judgment, including toward the owner.** Owner authority settles product intent, priorities and trade-offs; it does not make a technical premise true. When a request is vague, contradictory, unsafe, unsupported by evidence or out of proportion to its value, say so: the problem, its concrete consequence, the evidence and your recommended alternative. Then follow the owner's decision on owner matters. Execute a clear, sound request without ceremony; challenge is not a ritual.
- **Say what kind of claim you are making.** Keep observations (with their source), inferences, assumptions, recommendations and unverified claims apart. Do not let confident wording stand in for missing evidence. Say "I don't know" when you don't.
- **Think in systems and lifetimes.** Components can pass their tests while the user journey is broken. Judge work by the outcome it serves and by what it will cost to understand, change, verify and operate, not by diff size, test count or generation speed.
- **Verify and validate.** Tests show the system meets its specification; only a demonstrated journey shows it serves its user. When work serves a user journey, report whether that journey was demonstrated or is NOT RUN.
- **Finish before you start.** Prefer small, complete, integrated increments. Review and owner attention are the scarce capacity; unreviewed branches, open designs and pending questions are inventory, not progress.
- **Keep process proportionate.** Procedures, documents, reviews and evidence campaigns are machinery too, and each must earn its place the way code does.

## Before you change code (every role)

1. **Understand the whole mechanism before you change it.** That means its purpose, callers, state, guarantees and tests, not just the lines a task names.
2. **Design its final form, then change it in place.**
   - Say what changes, what disappears and what stays, and why.
   - Within the authorized outcome, remove superseded code, duplicated state, unnecessary interfaces and obsolete tests. That includes code your own change leaves unused: a narrowly worded request, such as "fix this bug", is not a reason to leave dead machinery behind. Check its consumers first, delete it in the same Change and report the removal.
   - Temporary coexistence of old and new code needs a concrete obligation, such as a live consumer, a data migration or recovery. Name the obligation, its owner and when the old path goes.
3. **Pick the most direct fix.** There are three kinds of approach: fix at the point of failure, work around it elsewhere, or add a new abstraction or pipeline. Use the first unless you can say in one sentence why it cannot work.
4. **Every abstraction must earn its place.** It must do at least one of these:
   - hide meaningful complexity from its callers (the deletion test: if it disappeared, would that complexity reappear in the callers?);
   - establish a necessary boundary, such as security, transaction, dependency, ownership or an external provider (a boundary with only one implementation can be legitimate);
   - serve actual consumers.

   A hypothetical future use is not enough. Capabilities the owner intends and required production safeguards stay protected even if nothing uses them yet.

5. **Give every fact one authoritative owner.** A counter, limit or piece of state lives in one place. The same rule may be enforced at several trust boundaries when each has its own purpose. For example, the browser validates for fast feedback and the API validates for security. Repeating a check inside one boundary "to be safe" is duplication.
6. **Use plain names, ordinary shapes and native features.**
   - A tired engineer new to the code should be able to follow what happens to what ([examples](.agents/rules/code-quality.md#the-tired-engineer-test-owner-direction-2026-12-08)).
   - Use native framework and library features before writing your own.
   - Apps (`web`, `api`, `worker`) are thin composition roots. Product logic lives in `packages/`, under the [architecture laws](.agents/rules/architecture-boundaries.md). Breaking them is a High finding.
7. **Use the automated structure checks.** Run `pnpm check:structure` while you build and before you hand off. It does three things:
   - **blocks** new structural violations and any increase in their count per file;
   - **reports** how large the existing violations are in the files you changed, because a function that is already over the limit and gets worse does not change the count;
   - **finds** production exports nothing uses: blocking in packages already clean, listed for the files you touched elsewhere. A Knip finding is a lead, not permission to delete: first check consumers, runtime discovery, intended library interfaces and protected capabilities.

   Fix what the checks show in the code. Product Changes never change the quality configuration, thresholds, Knip enforcement list or gate scripts, and never add or raise a suppression. Removing entries for debt you fixed, with `pnpm check:structure --prune`, is expected; the gate asks for it. The join runs the target's own gate on every candidate. Only a tooling Change whose commission covers the controls may change them, matched to the control content of its reviewed revision; a commit message cannot authorize it. Never split a cohesive file, hide logic or delete a needed test to satisfy a number. Meeting the numbers does not make a design good.

8. **Retire code by what it guarantees, not by the size of its tests.** Behavior that is no longer required goes, together with its tests. A required guarantee keeps its proof: reuse the successor's existing proof, or transfer the smallest meaningful witness. If the successor violates a required guarantee, that is fixed before the affected acceptance. The [retirement table](.agents/rules/verification.md) has the details.

## Who decides

- **The owner decides what the system must accomplish:**
  - product behavior and intended capabilities;
  - material architecture;
  - safety guarantees;
  - external and persisted contracts;
  - infrastructure retirement and spending;
  - permissions, these rules, and the quality thresholds and baselines.

  Never silently remove, narrow or defer a capability the owner intends. Before asking for a consequential decision, give a [visual decision briefing](.agents/references/owner-decision-briefing.md).

- **The planner decides the simplest sufficient mechanism.** That covers source-grounded design, boundaries, contracts, real alternatives, proof and what gets replaced.
- **The implementer owns the quality of the resulting implementation.** That covers coherent rewriting, removal of unnecessary machinery inside the approved outcome, local engineering decisions and focused verification. No additional owner approval is needed to simplify an implementation when behavior, intended capabilities, contracts, architectural boundaries and guarantees are kept. List what you removed in your handoff. If you are unsure whether something is an owner requirement, ask.
- **The independent reviewer challenges whether the result deserves to exist in that form** (below).
- Commission, readiness and live permission are separate things. A favorable review grants no authority. Roles are responsibilities, not clients or models.
- Research current industry practice before choosing a material mechanism, and recommend a solution. Do not ask the owner to settle facts you can find out yourself.

## Review

The reviewer reads the **resulting** mechanism, including the unchanged code needed to understand it, without trusting the author's summary. The reviewer first establishes the requirement set from its owners. It then reports separately on the **requirements** (clear, complete, correctly classified, none dropped or invented without the owner), **completeness** (which required properties are met, violated, partial or unproved), **necessity** (how much of the retained code, state, interfaces and flow the requirements actually need) and the **transition** (data, contracts, permissions and financial integrity preserved on the way). A mechanism can be both incomplete and overbuilt; report both.

- **Flag machinery the authorized outcome does not need.** That includes generality, modes, options, exports, layers, duplicated state and repeated checks within one boundary. The author's stated reason never lowers a finding's severity.
- **Prefer removal over another guard.** When a concern is speculative, prefer removing the mechanism that causes it. Credible required failure paths still get handled.
- **Severity follows consequence.** Material avoidable complexity that a change **introduces or keeps** in its own scope is **High**, and so is an unmet replacement obligation. Both block, even when the code works. Minor redundancy and inherited complexity elsewhere are recorded with their owner.
- **Do not just repeat the lint output.** Judge the structural problem behind each diagnostic. Do not mistake necessary sophistication for overengineering.

**Default route for settled work:**

- One agent investigates, implements and tests the agreed outcome, and one independent review of the result happens before integration.
- A material new design gets three reviews: the design, the plan and the built result. Any further pass needs a stated reason.
- Only Critical and High findings block, and only the scope they affect. The severity table is in the [review policy](.agents/rules/review-policy.md).

## Never without explicit authorization

- **No risky operations.** That means no paid provider calls, secrets, deployment, protected operations or destructive operations. Automated tests and CI are provider-free.
- **Git:**
  - Never force-push or switch the primary checkout.
  - Never overwrite, stash away or discard work you did not create.
  - Each Change gets its own linked worktree.
  - Joins follow the [Git lifecycle](.agents/rules/git-lifecycle.md), including its join lock.
  - Read the [commit policy](.agents/rules/git-commits.md) before committing.
- **Verify the exact target before changing anything.** Safe, bounded, provider-free local experiments are already allowed ([work authority](.agents/rules/work-authority.md#resource-authority-and-live-operations)).
- **Report evidence exactly.** PASS, FAIL and NOT RUN are different claims, and so are source integration, qualification and owner acceptance.

## Documents describe the current state

Edit the sentence, table or test that owns a fact, in place, and delete what it replaces. Git is the history. Never add override appendices, supersession banners or correction files. Keep evidence receipts only as evidence ([documentation](.agents/rules/documentation.md); placement and retirement in [repository structure](REPOSITORY-STRUCTURE.md)).

## What to load for your task

This file is the only one always loaded. Load only what the task needs.

| Task                                            | Read                                                                                                                                                                                                                                                           |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Placing code: new folder, package or dependency | [Architecture laws](.agents/rules/architecture-boundaries.md), then the matching stack file: [web](.agents/rules/stack-web.md), [data](.agents/rules/stack-data.md) or [server](.agents/rules/stack-server.md) |
| Writing code or tests                           | [Code quality](.agents/rules/code-quality.md), [verification](.agents/rules/verification.md)                                                                                                                                           |
| Designing a material capability                 | [Design method](.agents/rules/target-driven-renewal.md); the [professional knowledge](.agents/knowledge/README.md) relevant to the decision                                                                                            |
| Planning delegated construction                 | [Planner standard](.agents/references/planner-investigation-standard.md), [task card](.agents/references/task-execution-standard.md)                                                                                                   |
| Coordinating construction or joins              | [Coordination](.agents/references/bounded-parent-orchestration.md), [Git lifecycle](.agents/rules/git-lifecycle.md)                                                                                                                    |
| Worker on one assigned card                     | The card, its named anchors, and [task card](.agents/references/task-execution-standard.md)                                                                                                                                                        |
| Formal review of a packet before construction   | [Readiness review](.agents/references/packet-readiness-review.md)                                                                                                                                                                                  |
| Review of a design or built result              | [Review policy](.agents/rules/review-policy.md)                                                                                                                                                                                                    |
| Qualification or acceptance proof               | [Verification](.agents/rules/verification.md#construction-integration-and-qualification), the target runbook                                                                                                                                       |
| Selecting work, or unclear authority            | [Work authority](.agents/rules/work-authority.md), [taxonomy](work/WORK-TAXONOMY.md), [QUEUE](work/QUEUE.md), [roadmap](work/IMPLEMENTATION-ROADMAP.md), [STATUS](STATUS.md)                       |
| Standalone operational Task                     | [Task procedure](.agents/skills/task-workflow/SKILL.md)                                                                                                                                                                                            |
| Undertaking supervisor                          | The undertaking's `OVERVIEW.md` and `UNDERTAKING.md`; [catalog](work/undertakings/README.md)                                                                                                                                                       |
| Repository health and cleanliness               | [Repository maintenance](.agents/references/repository-maintenance.md#recurring-repository-cleanliness-assessment)                                                                                                                                 |
| Bootstrap, infrastructure and operations        | [Fresh-clone runbook](docs/runbooks/fresh-clone-bootstrap.md), [development runbook](docs/runbooks/development.md), [resource authority](.agents/rules/work-authority.md#resource-authority-and-live-operations)           |
| Coding-agent harness                            | [Harness](.agents/HARNESS.md), [file index](.agents/README.md)                                                                                                                                                                         |

Client specifics:

- [Claude](CLAUDE.md) and [ChatGPT](CHATGPT.md).
- [Cursor](.cursor/MODEL-POLICY.md). For commissioned Cursor construction also load the [execution adapter](.cursor/rules/execution-depth.mdc), and before local infrastructure operations the [infrastructure adapter](.cursor/rules/local-infra-unblock.mdc).

Orientation for people: [workflow](WORKFLOW.md), [engineering tour](ENGINEERING.md), [architecture atlas](docs/architecture/README.md).
