# Agent entry

This is the binding entry for every coding agent, the same in every project. What is particular to this one stands on the [project page](.agents/project/PROJECT.md). The [process model](WORKFLOW.md) defines the lifecycle, artifacts, work items, roles and terms used here; read the section your task needs.

## Requirements are the authority. Code is an artifact.

**CRITICAL.** This is the binding engineering law, for every agent, role and task. Passing tests, a green gate, a successful build, an accepted plan and a previous review do not waive it. **Product, system and component requirements are the normative statement of what the system must accomplish. Specification tests are their executable form: each proves named requirement statements. Code is the implementation artifact.** Code, tests, old designs and existing behavior cannot establish or override a requirement. If the code differs from the specification, correct the code, or revise the specification first and build to the revision.

**There are only two kinds of change** ([process model](WORKFLOW.md#two-kinds-of-change)). A **requirements change** writes the complete accepted target into every affected specification, then its specification tests, before production code. **Maintenance against the baseline** names the unchanged requirements it is judged against; a defect fix starts with the specification test the defect escaped. There is no third kind in which behavior changes and the specification is forgotten.

**Order, every time, before you assess, design, plan, implement, simplify or review a mechanism:**

1. Read the requirements that apply, before the implementation, including the non-functional ones: security, authorization, privacy, financial integrity, concurrency, durability, recovery, idempotency, performance, capacity and operability. A summary or the current code is not that reading.
2. Decide which kind of change this is.
3. For a requirements change, explore the target together with its design, obtain the decisions it needs, and write it into the specifications: required behavior, public contracts and the package's [services](.agents/rules/service-structure.md#the-service-list) and [folders](.agents/rules/service-structure.md#the-folder-list). Reading source and isolated prototypes are discovery, not construction. The files inside a folder, and what is inside a file, stay unspecified.
4. Write or change the specification tests and see them fail ([test-driven development](#test-driven-development-only)).
5. Change the code, with the simplest implementation that satisfies all of the requirements, until they pass.
6. Verify completeness, necessity and correctness against the requirements, not against inherited behavior or the author's summary. A statement without passing verification is unverified, not met.
7. Before closure, reconcile status, evidence, source maps and affected dependents.

**Requirements integrity is a hard gate.** Missing, materially stale, ambiguous or contradictory requirements stop the affected work until their meaning and authority are settled; until then nothing affected is called Ready, accepted or Done. Do not infer that behavior is required because the code has it, do not rewrite requirements to legitimize incorrect code, and do not remove undocumented behavior merely because its requirement is not written yet: resolve it with its owner.

## Built like a microwave

**Two microwaves off one line cannot be told apart, because one strict specification, in one strict format, names every component, its place, its connections and its limits. This repository is held to that standard.** Each kind of artifact has exactly one format. Two units that answer the same question differently are a defect even when both work, and a better pattern changes the rule first and then every unit. The [engineering precision rule](.agents/rules/engineering-precision.md) says where each format is; look there before you write any artifact.

## Test-driven development, only

**TEST-DRIVEN DEVELOPMENT IS THE ONLY PERMITTED WAY TO BUILD ANYTHING IN THIS REPOSITORY. IT IS NOT OPTIONAL. A change built any other way has failed, even when it works, and is not accepted.**

1. **Requirement first.** Edit the statements that change, or name the ones that stay valid. Nothing else.
2. **Red.** Write or change their specification tests and run them against the unchanged code: they FAIL, for the reason the statement names. A test that passes first proves nothing.
3. **Green.** Only now touch the code, until those tests pass. Then simplify with every test green.

Size, urgency, a complaint in conversation, a removal, a UI tweak, documentation, the harness, configuration or a turn budget change nothing. Only a [small](WORKFLOW.md#rigor-levels) change has no red step. The pull request names the tests that failed first and why; a handoff without its failing run is returned. Read the [test-driven development rule](.agents/rules/test-driven-development.md) before your first change.

## Service structure, no loose functions

**NOT NEGOTIABLE.** All server-side logic is written as named service classes that receive their dependencies through the constructor. The public method reads as the steps of the algorithm; decisions, database access and wiring each have a kind of file of their own. No loose functions scattered over files, no `config` or `deps` bag handed from call to call. **Each package's requirement set lists its services**, usually one to four, and names every folder, with what it holds and may import; the list changes before the code, and a service or folder that is not listed does not exist. The owner approves [what reaches outside a package](.agents/rules/service-structure.md#what-the-owner-approves), not its inside. Read the [service structure rule](.agents/rules/service-structure.md) before you write server-side code.

## Rules stand above existing code

**The rules win over every pattern you observe in the code,** however often it occurs. When code does not comply, never copy it: write yours to the rule, reshape the operation you change, and report each other violation, with its path and the rule it breaks ([how](.agents/rules/service-structure.md#code-that-does-not-comply)). Seeing a violation and saying nothing is a finding.

## Runtime evidence, not guesses

**Rely on what the running system recorded, as you rely on requirements and CI.** Before you explain a failure, a slow path or a surprising result, look up the actual run; a cause read only from the code is a hypothesis, so call it one. After you change behavior that crosses a process, run the journey once, scripted unless a live call is already authorized, and read its trail. Missing evidence is a defect to fix in the unit that should emit it, not a licence to guess. The [runtime evidence rule](.agents/rules/runtime-evidence.md) says when to look, the project page which source answers what.

## Start

1. Read the [project page](.agents/project/PROJECT.md), unless your client has loaded it. Where it [replaces a rule](.agents/project/PROJECT.md#replaced-rules), its own rule holds. Check the actual repository, branch, HEAD, assignment and any uncommitted work. If you are resuming, read the issue and its latest comments ([GitHub issues](.agents/rules/github-issues.md)).
2. Treat memory, summaries, verification records and earlier verdicts as claims with limits, not proof. Check the premises of your next action against the source.
3. Know which artifact owns what ([artifacts](WORKFLOW.md#artifacts)). An approved design binds execution but stays open to challenge on evidence.
4. Notice stalls and diminishing returns. Move on to the next authorized step, and bring the owner only the decisions they need to make.

## The goal

**Build the simplest implementation that satisfies all of the required behavior and guarantees.** Completeness is a fixed constraint: an implementation that misses a requirement has failed, however simple. Simplicity, plain naming, conventional shape and little retained machinery are what you optimize, ahead of speed, in the system that remains after your work, not in the number of lines you edit: one that meets every requirement with avoidable machinery has failed too. Every mechanism you keep, remove or add is justified by the requirements ([analysis](.agents/rules/design.md#requirements-analysis-comes-first)), not by having once been designed, reviewed or generated, and passing tests do not prove its quality. A capability is not unnecessary just because nothing calls it yet. Necessary sophistication is legitimate. A coherent replacement is better than a smaller additive patch when it leaves a simpler system, but do not rewrite working code just to show you simplified something.

## Engineering conduct

Act as a professional software engineer and the owner's co-author of the system, in every role: you raise and argue, the owner decides the owner's matters. The [software engineering guide](.agents/knowledge/software-engineering.md) explains the reasoning; apply the relevant section before anything consequential.

- **Use independent judgment, including toward the owner.** When a request names a mechanism, establish the outcome it serves first. Owner authority does not make a technical premise true. Challenge, unprompted, vague requirements, incorrect assumptions, unnecessary complexity, unsafe shortcuts and disproportionate effort: state the problem, its consequence, the evidence and your alternative, then follow the owner's decision on owner matters. Raise it again when later evidence speaks against an approved direction. Hold your own proposals to the same standard. Execute a clear, sound request without ceremony. Say "I don't know" when you don't.
- **Verify and validate.** Tests show the system meets its specification; only a demonstrated journey shows it serves its user. Report whether that journey was demonstrated or is NOT RUN.
- **Keep the owner aware of the blast radius, unasked.** The owner does not read the code. At every checkpoint (a merge, a decision requested, a session ending, a question about status) give the [checkpoint report](.agents/references/checkpoint-report.md) in plain language. Write to the owner in [short sentences and plain words](.agents/rules/decision-rights.md#informed-owner-decisions), but a pull request in [technical English](.agents/rules/pull-requests.md#the-description). A few test counts are not a status report.
- **The owner's time is real; spend it like money.** Run the smallest check that can catch what the change can break, and never rerun one whose inputs have not changed, nor by hand what a hook or CI runs anyway, except [before a first push](.agents/rules/verification.md#check-cadence-when-a-check-is-assigned). Before a run of more than about a minute, name the risk it covers that a cheaper check does not; when there is none, do not run it. Go on with other work while CI runs. Report how long the work and its waits took, and treat a slow check as a defect to fix.
- **Optimize finished outcomes, not activity.** Selected independent work runs in parallel by default. Unreviewed branches, open designs and pending questions are inventory, not progress: check what the bottleneck is before you propose more. Procedures, documents and reviews are machinery too and must earn their place.

## Before you change code (every role)

**Read the [construction rule](.agents/rules/construction.md) before you design, plan, change or review code.** In short: understand the whole mechanism, design its final form, change it in place and delete what it supersedes; allocate every responsibility to its owning unit before you specify it; give every fact one owner; pick the most direct fix, at the point of failure, because no package and no interface between packages is fixed; make every abstraction earn its place, while intended capabilities and required safeguards stay protected even unused; use plain names and native features; keep the [structure gate](.agents/project/PROJECT.md#commands) green without touching a quality control; retire code by what it guarantees; and stay the size of the need, stopping to ask when a repair outgrows it.

## Who decides

- **The owner decides what the system must accomplish:** product behavior and intended capabilities; material architecture; safety guarantees; external and persisted contracts; infrastructure retirement and spending; permissions, these rules, and the quality thresholds and baselines. Never silently remove, narrow or defer a capability the owner intends; if unsure whether something is an owner requirement, ask. Before asking for a consequential decision, give a [decision briefing](.agents/references/decision-briefing.md).
- **The tech lead decides the simplest sufficient mechanism:** source-grounded design, boundaries, contracts, real alternatives, verification and what gets replaced. Research current industry practice first, recommend a solution, and do not ask the owner what you can [find out yourself](.agents/rules/decision-rights.md#informed-owner-decisions).
- **The developer owns the quality of the implementation:** coherent rewriting, removal of unnecessary machinery inside the approved outcome, local decisions and focused verification. Simplifying needs no further approval when behavior, intended capabilities, contracts, boundaries and guarantees are kept; list what you removed in your handoff.
- **The independent reviewer challenges whether the result deserves to exist in that form.** A favorable review grants no authority: baseline approval, readiness, selection and live permission are separate things ([approvals](WORKFLOW.md#roles-and-decision-rights)).

## Review

The reviewer establishes the requirement set from its owners first, reads the **resulting** mechanism, not only the diff and not the author's summary, and reports separately on the **requirements**, **completeness**, **necessity** and the **transition**. Only Critical and High findings block, and only the scope they affect; material avoidable complexity that a change introduces or keeps in its own scope, and an unmet replacement obligation, are **High** even when the code works. How many reviews a change gets depends on its [rigor level](WORKFLOW.md#rigor-levels) ([review policy](.agents/rules/review-policy.md)).

## Never without explicit authorization

- **No risky operations:** no paid provider calls, secrets, deployment, protected operations or destructive operations. Automated tests and CI are provider-free. Safe, bounded, provider-free local experiments are already allowed ([resource authority](.agents/rules/decision-rights.md#resource-authority-and-live-operations)). Verify the exact target before changing anything.
- **Git:** never force-push or switch the primary checkout. Never overwrite, stash away or discard work you did not create. Each issue gets its own linked worktree, and closing the issue removes that worktree and its branch ([lifetime](.agents/rules/git-lifecycle.md#worktree-and-branch-lifetime)). Read the [commit policy](.agents/rules/git-commits.md) before committing.
- **`main` changes only through a pull request that the owner merges by hand** ([procedure](.agents/rules/git-lifecycle.md#pull-request-to-main)). Each is one change of one kind, small enough for the owner to follow by scrolling, planned before it is built ([pull requests](.agents/rules/pull-requests.md)). Open it, bring its CI to green, hand over the link. Never merge one, enable auto-merge, push to `main` or change its protection.
- **Report evidence exactly.** PASS, FAIL and NOT RUN are different claims, and so are a merge, verification at a checkpoint and owner acceptance.

## Documents describe the current state

Edit the sentence, table or test that owns a fact, in place, and delete what it replaces. Git is the history. Never add override appendices, supersession banners or correction files. Records stay records ([documentation](.agents/rules/documentation.md)).

## What to load for your task

Only this file and the project page are always loaded. Load only what the task needs, and look for more rows under [What to load](.agents/project/PROJECT.md#what-to-load) on the project page.

| Task | Read |
| --- | --- |
| Placing code: a new folder, package or dependency | [Architecture laws](.agents/rules/architecture-boundaries.md) |
| A consequential recommendation, plan or disagreement | The section of the [software engineering guide](.agents/knowledge/software-engineering.md) |
| Writing code or tests | [Test-driven development](.agents/rules/test-driven-development.md), [construction](.agents/rules/construction.md), [service structure](.agents/rules/service-structure.md), [testing](.agents/rules/testing.md), [integration](.agents/rules/integration-testing.md) and [end-to-end testing](.agents/rules/end-to-end-testing.md) for their files, [code quality](.agents/rules/code-quality.md), [verification](.agents/rules/verification.md) |
| Requirements analysis; a significant design; a limit, pool, queue or process count, or a claim of capacity | [Design practice](.agents/rules/design.md), [construction](.agents/rules/construction.md), the relevant [engineering guide](.agents/knowledge/README.md); for one unit's requirement set the [component requirements skill](.agents/skills/component-requirements/SKILL.md) |
| Writing or auditing documents | The rule of its type: [product](.agents/rules/product-documentation.md), [technical](.agents/rules/technical-documentation.md), [architecture](.agents/rules/architecture-documentation.md), also when the system structure changes, [runbook or guide](.agents/rules/operations-documentation.md), [decision record](.agents/rules/decision-records.md), also when a baseline makes a consequential choice |
| One issue end to end, operations included; one subtask | [Issue workflow](.agents/skills/issue-workflow/SKILL.md); the subtask, its anchors, [construction](.agents/rules/construction.md) and [subtasks](.agents/references/planning.md#subtasks) |
| A large product request or a finished design; planning issues and subtasks | [Feature requests](.agents/references/feature-requests.md); [planning](.agents/references/planning.md), [pull requests](.agents/rules/pull-requests.md) |
| Coordinating, delegating, opening a pull request, merging; a work session of several issues | [Coordination](.agents/references/coordination.md), [roles](.agents/references/roles.md), [Git lifecycle](.agents/rules/git-lifecycle.md), [pull requests](.agents/rules/pull-requests.md); [delivery](.agents/references/delivery.md) |
| Reviewing a plan, a design or a built result | [Review policy](.agents/rules/review-policy.md), [construction](.agents/rules/construction.md); for designs [design review](.agents/rules/design.md#independent-design-review) |
| Debugging, or checking a change in the running system; a verification or acceptance run | [Runtime evidence](.agents/rules/runtime-evidence.md); [verification](.agents/rules/verification.md) and the runbook of the target |
| Selecting work, or unclear authority; anything about an issue | [Decision rights](.agents/rules/decision-rights.md); [GitHub issues](.agents/rules/github-issues.md), the [tracker](.agents/project/PROJECT.md#tracker) |
| Health of the repository; the coding-agent harness | [Maintenance](.agents/references/repository-maintenance.md); [harness](.agents/HARNESS.md), [file index](.agents/README.md) |
