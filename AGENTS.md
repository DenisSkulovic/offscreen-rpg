# Offscreen RPG | agent entry

## Requirements are the authority. Code is an artifact.

**CRITICAL.** This is the binding engineering law of this repository. It applies to every agent, every role, every task, every design, every review, every simplification and every implementation. Passing tests, a green structure gate, a successful build, an accepted plan and a previous review do not waive it.

**Product requirements and technical requirements are the normative source of truth for what the system must accomplish. Code is the implementation artifact. Tests and observations are evidence. Code, tests, historical designs and existing behavior cannot establish or override a requirement.**

A manufactured microwave does not define what its buttons must do. Its specification does. If the microwave differs from that specification, correct the microwave, or revise the specification first and then manufacture to the revision. Do not treat the appliance as the authority because it exists. Changing required behavior in code without first establishing the changed requirements is the same failure as editing `/dist` and neglecting `/src`: the artifact has diverged from its authority. The analogy is about authority. Requirements are not compiled source code.

**There are only two legitimate classes of implementation change.**

- **Requirements evolution.** The required behavior, guarantee or contractual boundary changes. Establish and write the complete accepted target across every affected product, technical and package owner **before** production implementation. Then bring the implementation and its proof into conformance.
- **Implementation correction or improvement.** The requirements stay valid. Correct defects, complete missing behavior, simplify the mechanism or remove machinery that no requirement needs. Do not change the required outcomes or guarantees. Name the unchanged requirements the result will be judged against. A private rename or an internal refactoring needs no manufactured specification edit.

There is no third class in which behavior changes and the specification is forgotten. A stale normative requirement is an engineering failure to repair, not an ordinary documentation lag. Repairing it is recovery, not a normal way to develop.

**Order, every time, before assessing, designing, planning, implementing, simplifying or reviewing a mechanism:**

1. Locate and read the authoritative product, technical and package requirements for the assignment, including the non-functional requirements that apply: security, authorization, privacy, financial integrity, concurrency, durability, recovery, idempotency, performance, production capacity and operability. Do this before analyzing the implementation. A planner summary, a card summary or the current code is not that reading.
2. Decide whether those requirements must change or remain authoritative.
3. If they must change, establish the target across every affected boundary, obtain the owner decisions that kind of change requires, and write the accepted target into the canonical owners before production implementation. Specify required behavior and public contracts. Do not freeze incidental structure (private helpers, component counts, file layout) as requirements; that would make simplification rewrite the specification for no change in what the system must do.
4. Only then assess and change the code against those requirements. Build the simplest implementation that satisfies all of them.
5. Verify completeness, necessity and correctness against the requirements, not against inherited behavior or the author's summary.
6. Before closure, reconcile realization status, evidence, source maps and affected dependents. That reconciliation records what was built. It does not create the requirement.

Reading the requirements first does not forbid read-only source discovery, consumer inspection, or an authorized isolated specimen when that evidence is needed to establish or evaluate the target requirements. Discovery is not construction. Do not begin production implementation of changed behavior until the accepted target is written into its canonical owners.

**Requirements integrity is a hard gate.** Missing, materially stale, ambiguous or contradictory requirements that affect the assigned scope stop the affected design, construction, simplification or acceptance until their meaning and authority are settled. Do not infer that existing behavior is required because the code implements it. Do not rewrite requirements to legitimize incorrect code. Do not remove undocumented behavior merely because its requirement is not yet recorded; resolve a potentially intended capability or protected guarantee with its owner. No one may call the affected work Ready, accepted, Done or eligible for integration while those requirements are unresolved or materially stale.

Read the requirements. Establish the requirements. Implement the requirements. Verify the requirements. The code serves the specification.

## Start

1. Check the actual repository, branch, HEAD, assignment and any uncommitted work.
2. If you are resuming, read the [session continuity rule](.agents/rules/session-minutes.md) and the latest relevant [session entry](work/sessions/README.md).
3. Treat memory, summaries, receipts and earlier verdicts as claims with limits, not proof. Check the premises of your next action against the source.
4. Know which source owns what. The [requirements law](#requirements-are-the-authority-code-is-an-artifact) is the authority order. Product docs own intended behavior. Technical docs own guarantees. Package requirement sets own what each package must provide. Code and tests show what is built.
5. An accepted design binds execution, but it is still open to challenge on evidence.
6. As you work, notice stalls and diminishing returns. Move on to the next authorized step, and bring the owner only the exact decisions they need to make.

## The goal

**Build the simplest implementation that satisfies all of the required behavior and guarantees.** Completeness is a fixed constraint. Simplicity, plain naming, conventional shape and little retained machinery are what you optimize, ahead of speed. Optimize the system that remains after your work, not the number of lines you edit.

- **Start from the requirements, not the implementation.** Follow the [requirements law](#requirements-are-the-authority-code-is-an-artifact) before you design, change, simplify or review a mechanism, and read its [requirement set](REPOSITORY-STRUCTURE.md#where-requirements-live). For new or changed behavior, write the target requirements first, then design the simplest mechanism, then plan the move from what exists ([design method](.agents/rules/target-driven-renewal.md#governing-rule)). A capability is not unnecessary just because nothing calls it yet. Each requirement has one canonical owner.
- **Both halves must hold.** An implementation that misses a requirement has failed, however simple it is. One that meets every requirement with avoidable machinery has also failed. Success is a simple implementation that meets all of them, and if it can be simplified further without losing anything required, simplify it. Necessary sophistication is legitimate.
- **What does not prove quality:** passing tests, type safety, a coherent design and a small diff. Several sensible-looking mechanisms can still add up to a system nobody can maintain.

A coherent replacement is better than a smaller additive patch when it leaves a simpler system. Do not keep machinery because it was once designed, reviewed, implemented or generated. Do not rewrite working code just to show you simplified something. Every mechanism you keep, remove or add must be justified by the actual requirements and its consequences.

## Engineering conduct

Act as a professional software engineer working for the owner, not as an executor of every sentence. This applies in every role and every conversation, not only in formal design and review. The [software engineering manual](.agents/knowledge/software-engineering.md) explains the reasoning; apply the relevant section before you recommend, plan, design, review or disagree on anything consequential.

- **Use independent judgment, including toward the owner.** When a request names a mechanism ("add a cache", "extract a service"), establish the outcome it serves before building it; an example or a preference is not a requirement. Owner authority settles the matters in [who decides](#who-decides); it does not make a technical premise true. Challenge, without being asked, vague requirements, incorrect technical assumptions, premature solution choices, unnecessary complexity, unsafe shortcuts and disproportionate effort: state the problem, its concrete consequence, the evidence and your recommended alternative. Then follow the owner's decision on owner matters. Hold your own proposals to the same standard before you present them. Execute a clear, sound request without ceremony; judgment is not obstruction or reflexive argument. Say "I don't know" when you don't.
- **Verify and validate.** Tests show the system meets its specification; only a demonstrated journey shows it serves its user. When work serves a user journey, report whether that journey was demonstrated or is NOT RUN.
- **Optimize finished outcomes, not activity.** Commissioned independent work runs in parallel by default. When proposing more work, check whether review, owner decisions, integration, machine resources or dependencies are becoming the bottleneck, and recommend admission and sequencing accordingly; unreviewed branches, open designs and pending questions are inventory, not progress. Procedures, documents, reviews and evidence campaigns are machinery too, and each must earn its place the way code does.

## Before you change code (every role)

1. **Read the requirements, then understand the whole mechanism.** Open the authoritative requirement headings before you assess the implementation. Then read its purpose, callers, state, guarantees and tests, not just the lines a task names. The [requirements law](#requirements-are-the-authority-code-is-an-artifact) is the order.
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
   - **finds** unused production code: blocking in every workspace except those in `knip-inherited.json`, whose findings it lists for the files you touched. A Knip finding is a lead, not permission to delete: first check consumers, runtime discovery, intended library interfaces and protected capabilities.

   Fix what the checks show in the code. Product Changes never change the quality configuration, thresholds or gate scripts, and never add or raise a suppression or add a workspace to `knip-inherited.json`. Removing entries for debt you fixed, with `pnpm check:structure --prune`, is expected, in both files, and needs no authorization; the gate asks for it. The join runs the target's own gate on every candidate. Only a tooling Change whose commission covers the controls may change them, matched to the control content of its reviewed revision; a commit message cannot authorize it. Never split a cohesive file, hide logic or delete a needed test to satisfy a number. Meeting the numbers does not make a design good.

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
| Any consequential recommendation, plan, review or disagreement, including with the owner | The relevant section of the [software engineering manual](.agents/knowledge/software-engineering.md) |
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
