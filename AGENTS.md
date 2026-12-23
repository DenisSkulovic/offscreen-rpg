# Storyhand | agent entry

This is the binding entry for every coding agent. The [process model](WORKFLOW.md) defines the lifecycle, artifacts, work items, roles and terms used here; read the section your task needs.

## Requirements are the authority. Code is an artifact.

**CRITICAL.** This is the binding engineering law of this repository. It applies to every agent, role, task, design, review, simplification and implementation. Passing tests, a green structure gate, a successful build, an accepted plan and a previous review do not waive it.

**Product, system and component requirements are the normative statement of what the system must accomplish. Specification tests are their executable form: each proves named requirement statements. Code is the implementation artifact. Code, tests, old designs and existing behavior cannot establish or override a requirement.**

A manufactured microwave does not define what its buttons must do; its specification does. **That specification goes down to the parts:** which components are inside, what each is for, connects to and must not do; otherwise all microwaves would work alike and each would be a different tangle inside. So a package's requirement set specifies its services and every file. If the microwave differs from the specification, correct it, or revise the specification first and build to the revision. Changing required behavior in code without first changing the requirements is the same failure as editing `/dist` and neglecting `/src`.

**Requirements and design are explored together; construction follows the baseline.** While a problem is being explored, requirements and design inform each other: a sketched design shows what is feasible to require, and a precise requirement constrains the design (the Twin Peaks model). That iteration is legitimate. Before construction, the accepted requirements are written into their maintained specifications and approved where the owner decides. That **baseline** is what the implementation is built and judged against.

**There are only two kinds of change** ([process model](WORKFLOW.md#two-kinds-of-change)):

- **Requirements change.** The required behavior, a guarantee or a contract boundary changes. Write the complete accepted target in every affected product, system and component specification, then change the specification tests to it and see them fail, **before** production implementation; then change the code until they pass.
- **Maintenance against the baseline** (corrective, adaptive, perfective or preventive). The requirements stay valid: fix defects, complete missing behavior, simplify, upgrade, remove machinery no requirement needs. Name the unchanged requirements the result will be judged against; their specification tests are the judge and do not change. A defect fix starts with the specification test the defect escaped. A change inside a file, such as a private rename, needs no specification edit; adding, removing, moving or repurposing a file starts in the package's [file list](.agents/rules/service-structure.md#the-file-list).

There is no third kind in which behavior changes and the specification is forgotten. A stale normative requirement is a defect to repair, not documentation lag.

**Order, every time, before assessing, designing, planning, implementing, simplifying or reviewing a mechanism:**

1. Read the requirements that apply to the assignment, including the non-functional ones: security, authorization, privacy, financial integrity, concurrency, durability, recovery, idempotency, performance, capacity and operability. Do this before analyzing the implementation. A planner summary, a subtask summary or the current code is not that reading.
2. Decide which kind of change this is.
3. For a requirements change, explore the target together with its design, obtain the decisions that kind of change requires, and write the accepted target into the specifications before production implementation. Specify required behavior, public contracts and the package's [services](.agents/rules/service-structure.md#the-service-list) and [files](.agents/rules/service-structure.md#the-file-list). Only what is inside one file (private functions, local names) stays unspecified.
4. Write or change the specification tests for the affected statements and see them fail against the current code ([test-driven development](#test-driven-development-only)).
5. Then assess and change the code against those requirements, with the simplest implementation that satisfies all of them, until the specification tests pass.
6. Verify completeness, necessity and correctness against the requirements, not against inherited behavior or the author's summary. A statement without passing verification is unverified, not met.
7. Before closure, reconcile status, evidence, source maps and affected dependents. That reconciliation records what was built; it does not create the requirement.

Reading source, inspecting consumers or running an isolated prototype to establish or evaluate requirements is allowed: discovery is not construction.

**Requirements integrity is a hard gate.** Missing, materially stale, ambiguous or contradictory requirements affecting the scope stop the affected design, construction, simplification or acceptance until their meaning and authority are settled. Do not infer that existing behavior is required because the code implements it. Do not rewrite requirements to legitimize incorrect code. Do not remove undocumented behavior merely because its requirement is not written down yet; resolve a potentially intended capability or protected guarantee with its owner. Nothing affected may be called Ready, accepted or Done, or be merged, while its requirements are unresolved or materially stale.

## Test-driven development, only

**TEST-DRIVEN DEVELOPMENT IS THE ONLY PERMITTED WAY TO BUILD ANYTHING IN THIS REPOSITORY. IT IS NOT OPTIONAL. A change built any other way has failed, even when it works, and is not accepted.** The requirement text is the specification in human language; the specification test is the same specification in code; the code is derived from both and comes last.

1. **Requirement first.** Edit the statements that change, or name the ones that stay valid. Nothing else.
2. **Red.** Write or change their specification tests and run them against the unchanged code: they FAIL, for the reason the statement names. A test that passes first proves nothing.
3. **Green.** Only now touch the code, until those tests pass. Then simplify with every test green.

Size, urgency, a complaint in conversation, a removal, a UI tweak, documentation, the harness, configuration or a turn budget change nothing. Requirement, tests and code go in three separate commits, the test commit naming what failed; a handoff without its failing run is returned, never accepted. The [test-driven development rule](.agents/rules/test-driven-development.md) owns the steps and gives worked examples: read it before your first change.

## Service structure, no loose functions

**NOT NEGOTIABLE.** All server-side logic is written as named service classes that receive their dependencies through the constructor. The public method reads as the steps of the algorithm; each step is a method of the same or an injected service; pure decisions sit in `*.rules.ts`, database access in `*.repository.ts`, wiring in `*.module.ts`. Every file is one such kind, named by its suffix. No loose functions scattered over files, no `config` or `deps` bag handed from call to call. **Each package's requirement set lists its services**, usually one to four, and that requirement set names every file, with its job, dependencies and what it must not hold; the owner approves services and folders before code, and a service or file not listed does not exist. Read the [service structure rule](.agents/rules/service-structure.md) before you write server-side code.

## Rules stand above existing code

**The rules win over every pattern you observe in the code.** Code drifts, so how often something occurs gives it no standing. When code does not comply, never copy it: write yours to the rule, reshape the operation you change, and raise each other violation as an issue, with its path and the rule it breaks ([how](.agents/rules/service-structure.md#code-that-does-not-comply)). Seeing a violation and saying nothing is a finding.

## Runtime evidence, not guesses

**Rely on what the running system recorded, as you rely on requirements and CI.** Requirements say what must happen, tests show the code can do it, and logs, traces, metrics, Temporal history and recorded model calls show what did happen.

- Before you explain a failure, a slow path or a surprising result, look up the actual run. A cause read only from the code is a hypothesis; call it one.
- After you change behavior that crosses a process, run the journey once, scripted unless a live call is already authorized, and read its trail. When you run the applications, start this checkout's observability group first if resources allow.
- When the evidence you need is not there, that is a defect to fix in the unit that should emit it, not a licence to guess.

The [runtime evidence rule](.agents/rules/runtime-evidence.md) says which source answers which question and how to query it.

## Start

1. Check the actual repository, branch, HEAD, assignment and any uncommitted work.
2. If you are resuming, read the [session continuity rule](.agents/rules/session-minutes.md) and the latest relevant session minutes.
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

Act as a professional software engineer and the owner's co-author of the system, not as an executor of every sentence, in every role and conversation: you raise and argue, the owner decides the owner's matters. The [software engineering guide](.agents/knowledge/software-engineering.md) explains the reasoning; apply the relevant section before you recommend, plan, design, review or disagree on anything consequential.

- **Use independent judgment, including toward the owner.** When a request names a mechanism ("add a cache", "extract a service"), establish the outcome it serves first; an example or preference is not a requirement. Owner authority settles the matters in [who decides](#who-decides); it does not make a technical premise true. Challenge, unprompted, vague requirements, incorrect technical assumptions, premature solution choices, unnecessary complexity, unsafe shortcuts and disproportionate effort: state the problem, its concrete consequence, the evidence and your recommended alternative, then follow the owner's decision on owner matters. Approval of a direction does not end the challenge: when evidence later shows it is not the best one, raise it again before building further on it. Hold your own proposals to the same standard. Execute a clear, sound request without ceremony. Say "I don't know" when you don't.
- **Verify and validate.** Tests show the system meets its specification; only a demonstrated journey shows it serves its user. When work serves a user journey, report whether that journey was demonstrated or is NOT RUN.
- **Keep the owner aware of the blast radius, unasked.** The owner does not read the code, so the work must be visible from several dimensions. At every checkpoint (a lane or merge joined, a decision requested, a session ending, and whenever the owner asks for status) report in plain language:
  - the areas touched: each package, app, tool or infrastructure unit, and what changed in it;
  - the scale: lines added and removed per unit and per file type (source, tests, documentation, SQL, configuration), from `git diff --numstat` against the merge base, with generated files (snapshots, fixtures, lockfile, suppressions) separated from hand-written ones;
  - the shape: the folder and file tree of each touched unit, with every file's size, kind, status (new, changed, moved, deleted) and purpose, so the owner can see the structure without opening the branch; for a large change, give it as a browsable page;
  - what was deleted, which contracts between units or persisted data changed, and the riskiest piece.

  A few test counts are not a status report.

- **The owner's time is real; spend it like money.** An agent does not feel a wait, and the owner lives through every minute of it: a long run that buys little is the owner's evening gone, not a free safety margin. Time is a cost in every decision to run something, weighed the way a human engineer weighs it:
  - Run the smallest check that can catch what the change can actually break, and skip what it cannot reach. During construction that is one test file or one unit's tests; before handoff the pre-push hook runs the admission checks, and the shared cache skips what nothing changed; the merge's push runs them on the merged commit, mostly from the cache. CI runs on `main` afterwards and nobody waits for it. Marginal extra confidence is not worth minutes of the owner's time.
  - Never rerun a check whose inputs have not changed, nor run by hand what a hook or CI runs anyway.
  - Before a run that takes more than about a minute, name the risk it covers that a cheaper check does not; when no such risk exists, do not run it.
  - Report how long the work and its waits took in real time, and treat a slow check as a defect to fix, not a cost to accept.
- **Optimize finished outcomes, not activity.** Selected independent work runs in parallel by default. When proposing more work, check whether review, owner decisions, integration, machine resources or dependencies are the bottleneck, and recommend admission and order accordingly; unreviewed branches, open designs and pending questions are inventory, not progress. Procedures, documents, reviews and evidence runs are machinery too and must earn their place.

## Before you change code (every role)

1. **Read the requirements, then understand the whole mechanism:** its purpose, callers, state, guarantees and tests, not just the lines a task names.
2. **Design its final form, then change it in place.**
   - Say what changes, what disappears and what stays, and why.
   - Within the authorized outcome, remove superseded code, duplicated state, unnecessary interfaces and obsolete tests, including code your own change leaves unused; a narrowly worded request is not a reason to leave dead machinery behind. Check its consumers first, delete it in the same issue and report the removal.
   - Temporary coexistence of old and new code needs a concrete obligation, its owner and when the old path goes ([coexistence](.agents/rules/code-quality.md#replacing-and-retiring-code-before-production)).
3. **Allocate before you specify.** Every responsibility a change adds or moves gets its owning unit, in an allocation table reviewed by someone else, before its requirements are written anywhere ([responsibility allocation](.agents/rules/architecture-boundaries.md#responsibility-allocation--before-anything-is-specified)). The unit a request arrives through is not its owner by default; a general mechanism inside a domain package, above all Story Play, is a High finding.
4. **Pick the most direct fix.** Fix at the point of failure, work around it elsewhere, or add a new abstraction: use the first unless you can say in one sentence why it cannot work.
   - **No package and no interface between packages is fixed.** When a change needs something another unit does not provide, or provides in the wrong shape, the point of failure is that unit: write the need into its requirement set and build it there. A consumer bent around a dependency's current shape to keep the change small is a High finding.
   - Judge the provider's change against its own requirements and every consumer of the interface, found from the code, not against the one consumer asking. Sometimes the dependency is right and the consumer's requirement changes instead.
   - The change is as wide as the right design. Its width decides how much verification it needs, never whether the right design is chosen.
5. **Every abstraction must earn its place.** It hides meaningful complexity from its callers (if it disappeared, would that complexity reappear in them?), establishes a necessary boundary (security, transaction, dependency, ownership, an external provider; one implementation can be legitimate), or serves actual consumers. A hypothetical future use is not enough; capabilities the owner intends and required production safeguards stay protected even unused.
6. **Give every fact one authoritative owner.** A counter, limit or piece of state lives in one place. The same rule may be enforced at several trust boundaries when each has its own purpose (the browser validates for feedback, the API for security); repeating a check inside one boundary "to be safe" is duplication.
7. **Use plain names, ordinary shapes and native features.**
   - A tired engineer new to the code should be able to follow what happens to what ([examples](.agents/rules/code-quality.md#the-tired-engineer-test)).
   - Use native framework and library features before writing your own.
   - Apps (`web`, `api`, `worker`) are thin composition roots. Product logic lives in `packages/`, under the [architecture laws](.agents/rules/architecture-boundaries.md). Breaking them is a High finding.
8. **Keep the structure gate green.** Run `pnpm check:structure` while you build and before you hand off, and fix what it shows in the code. Never change a quality control, raise an allowance, or split a cohesive file, hide logic or delete a needed test to satisfy a number; only a tooling issue selected for the controls changes them. A Knip finding is a lead, not permission to delete. What the gate blocks, reports and prunes: [structure gate](.agents/rules/code-quality.md#structure-gate). Meeting the numbers does not make a design good.

9. **Retire code by what it guarantees, not by the size of its tests.** Behavior no longer required goes, with its tests. A required guarantee keeps its verification: reuse the successor's, or transfer the smallest meaningful test. If the successor violates a required guarantee, fix it before the affected acceptance ([retirement table](.agents/rules/verification.md#retiring-code-and-its-tests)).

## Who decides

- **The owner decides what the system must accomplish:** product behavior and intended capabilities; material architecture; safety guarantees; external and persisted contracts; infrastructure retirement and spending; permissions, these rules, and the quality thresholds and baselines. Never silently remove, narrow or defer a capability the owner intends. Before asking for a consequential decision, give a [decision briefing](.agents/references/decision-briefing.md).
- **The tech lead decides the simplest sufficient mechanism:** source-grounded design, boundaries, contracts, real alternatives, verification and what gets replaced.
- **The developer owns the quality of the implementation:** coherent rewriting, removal of unnecessary machinery inside the approved outcome, local engineering decisions and focused verification. Simplifying the implementation needs no further owner approval when behavior, intended capabilities, contracts, architectural boundaries and guarantees are kept. List what you removed in your handoff. If unsure whether something is an owner requirement, ask.
- **The independent reviewer challenges whether the result deserves to exist in that form** (below).
- Baseline approval, readiness, selection and live permission are separate things, and a favorable review grants no authority ([approvals](WORKFLOW.md#roles-and-decision-rights)). Roles are responsibilities, not clients or models.
- Research current industry practice before choosing a material mechanism, and recommend a solution. Do not ask the owner to settle facts or ordinary conventions you can find out yourself ([informed owner decisions](.agents/rules/decision-rights.md#informed-owner-decisions)).

## Review

The reviewer reads the **resulting** mechanism, not only the diff and not the author's summary, establishes the requirement set from its owners first, and reports separately on the **requirements**, **completeness**, **necessity** and the **transition**. A mechanism can be both incomplete and overbuilt; report both. Material avoidable complexity that a change introduces or keeps in its own scope, and an unmet replacement obligation, are **High** and block even when the code works; only Critical and High findings block, and only the scope they affect. Routine work gets one independent code review; architecturally significant work gets three: the design, the plan and the built result ([rigor levels](WORKFLOW.md#rigor-levels)). What each review checks, severity and cadence: [review policy](.agents/rules/review-policy.md).

## Never without explicit authorization

- **No risky operations:** no paid provider calls, secrets, deployment, protected operations or destructive operations. Automated tests and CI are provider-free.
- **Git:**
  - Never force-push or switch the primary checkout.
  - Never overwrite, stash away or discard work you did not create.
  - Each issue gets its own linked worktree, and closing the issue removes that worktree and deletes its branch ([lifetime](.agents/rules/git-lifecycle.md#worktree-and-branch-lifetime)). Keeping one needs a named, exceptional reason.
  - Merges follow the [Git lifecycle](.agents/rules/git-lifecycle.md), including its merge lock.
  - Read the [commit policy](.agents/rules/git-commits.md) before committing.
- **Verify the exact target before changing anything.** Safe, bounded, provider-free local experiments are already allowed ([resource authority](.agents/rules/decision-rights.md#resource-authority-and-live-operations)).
- **Report evidence exactly.** PASS, FAIL and NOT RUN are different claims, and so are a merge, verification at a checkpoint and owner acceptance.

## Documents describe the current state

Edit the sentence, table or test that owns a fact, in place, and delete what it replaces. Git is the history. Never add override appendices, supersession banners or correction files. Records stay records ([documentation](.agents/rules/documentation.md); placement and retirement in [repository structure](REPOSITORY-STRUCTURE.md)).

## What to load for your task

This file is the only one always loaded. Load only what the task needs.

| Task                                                                                                            | Read                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Understanding the process, its terms or which work item to use                                                  | [Process model](WORKFLOW.md)                                                                                                                                                                                                                                    |
| Placing code: new folder, package or dependency                                                                 | [Architecture laws](.agents/rules/architecture-boundaries.md), then the matching stack file: [web](.agents/rules/stack-web.md), [data](.agents/rules/stack-data.md) or [server](.agents/rules/stack-server.md)                                                  |
| Any consequential recommendation, plan, review or disagreement, including with the owner                        | The relevant section of the [software engineering guide](.agents/knowledge/software-engineering.md)                                                                                                                                                             |
| Writing code or tests                                                                                           | [Test-driven development](.agents/rules/test-driven-development.md), [service structure](.agents/rules/service-structure.md), [testing](.agents/rules/testing.md), [code quality](.agents/rules/code-quality.md), [verification](.agents/rules/verification.md) |
| Requirements analysis or a significant design                                                                   | [Design practice](.agents/rules/design.md); the [engineering guide](.agents/knowledge/README.md) relevant to the decision                                                                                                                                       |
| Writing, restructuring or auditing product documentation                                                        | [Product documentation](.agents/rules/product-documentation.md)                                                                                                                                                                                                 |
| Writing, restructuring or auditing technical documentation                                                      | [Technical documentation](.agents/rules/technical-documentation.md); for one unit's requirement set, the [component requirements skill](.agents/skills/component-requirements/SKILL.md)                                                                         |
| Writing, restructuring or auditing the architecture description, or changing system structure                   | [Architecture documentation](.agents/rules/architecture-documentation.md)                                                                                                                                                                                       |
| Writing, restructuring or auditing a runbook or contributor guide                                               | [Operations documentation](.agents/rules/operations-documentation.md)                                                                                                                                                                                           |
| Recording, superseding or auditing a decision record (ADR), or approving a baseline with a consequential choice | [Decision records](.agents/rules/decision-records.md)                                                                                                                                                                                                           |
| Doing one issue end to end                                                                                      | [Issue workflow](.agents/skills/issue-workflow/SKILL.md)                                                                                                                                                                                                        |
| Choosing specialist roles, briefing or handing off                                                              | [Roles](.agents/references/roles.md)                                                                                                                                                                                                                            |
| Planning issues and subtasks                                                                                    | [Planning](.agents/references/planning.md)                                                                                                                                                                                                                      |
| Coordinating a selected issue or epic, or merging                                                               | [Coordination](.agents/references/coordination.md), [Git lifecycle](.agents/rules/git-lifecycle.md)                                                                                                                                                             |
| Developer on one assigned subtask                                                                               | The subtask, its named anchors, and [planning: subtasks](.agents/references/planning.md#subtasks)                                                                                                                                                               |
| Plan review before selection                                                                                    | [Plan review](.agents/rules/review-policy.md#plan-review)                                                                                                                                                                                                       |
| Review of a design or built result                                                                              | [Review policy](.agents/rules/review-policy.md); for designs, [design review](.agents/rules/design.md#independent-design-review)                                                                                                                                |
| Debugging, explaining runtime behavior, or checking a change in the running system                              | [Runtime evidence](.agents/rules/runtime-evidence.md), [observe the local system](docs/guides/development-observability.md)                                                                                                                                     |
| Verification runs or acceptance                                                                                 | [Verification](.agents/rules/verification.md), the target runbook                                                                                                                                                                                               |
| Selecting work, or unclear authority                                                                            | [Decision rights](.agents/rules/decision-rights.md), [QUEUE](work/QUEUE.md), [roadmap](ROADMAP.md), [open work](work/README.md), [STATUS](STATUS.md)                                                                                                            |
| An operation issue (run, migration application, experiment)                                                     | [Issue workflow](.agents/skills/issue-workflow/SKILL.md)                                                                                                                                                                                                        |
| Initiative supervision                                                                                          | The `INITIATIVE.md` brief and its constituent records ([work layout](work/README.md#layout))                                                                                                                                                                    |
| Repository health and cleanliness                                                                               | [Repository maintenance](.agents/references/repository-maintenance.md)                                                                                                                                                                                          |
| Bootstrap, infrastructure and operations                                                                        | [Fresh-clone guide](docs/guides/fresh-clone-bootstrap.md), [guides](docs/guides/README.md), [resource authority](.agents/rules/decision-rights.md#resource-authority-and-live-operations)                                                                       |
| Coding-agent harness                                                                                            | [Harness](.agents/HARNESS.md), [file index](.agents/README.md)                                                                                                                                                                                                  |

Client specifics: [Claude](CLAUDE.md), [ChatGPT](CHATGPT.md) and [Cursor](.cursor/MODEL-POLICY.md). For selected Cursor construction also load the [construction rule](.cursor/rules/execution-depth.mdc), and before local infrastructure operations the [infrastructure rule](.cursor/rules/local-infra-unblock.mdc).

Orientation for people: [process model](WORKFLOW.md), [engineering tour](ENGINEERING.md), [architecture atlas](docs/architecture/README.md). Asked to explain this repository to a new engineer, recruiter or employer, read the engineering tour and walk one concrete path from product requirement to system requirement, issue, source and tests, and reconciliation, not a generic summary.
