# Storyhand | agent entry

This is the binding entry for every coding agent. The [process model](WORKFLOW.md) defines the lifecycle, artifacts, work items, roles and terms used here; read the section your task needs.

## Requirements are the authority. Code is an artifact.

**CRITICAL.** This is the binding engineering law of this repository, for every agent, role and task. Passing tests, a green gate, a successful build, an accepted plan and a previous review do not waive it.

**Product, system and component requirements are the normative statement of what the system must accomplish. Specification tests are their executable form: each proves named requirement statements. Code is the implementation artifact.** Code, tests, old designs and existing behavior cannot establish or override a requirement. If the code differs from the specification, correct the code, or revise the specification first and build to the revision. Changing required behavior in code first is the same failure as editing `/dist` and neglecting `/src`.

**Requirements and design are explored together; construction follows the baseline.** A sketched design shows what is feasible to require, and a precise requirement constrains the design; reading source, inspecting consumers or running an isolated prototype to establish or evaluate requirements is discovery, not construction. Before construction, the accepted requirements are written into their maintained specifications and approved where the owner decides. The implementation is built and judged against that **baseline**.

**There are only two kinds of change** ([process model](WORKFLOW.md#two-kinds-of-change)):

- **Requirements change.** The required behavior, a guarantee or a contract boundary changes. Write the complete accepted target in every affected product, system and component specification, then its specification tests, **before** production implementation.
- **Maintenance against the baseline.** The requirements stay valid: fix defects, complete missing behavior, simplify, upgrade, remove machinery no requirement needs. Name the unchanged requirements the result is judged against; their specification tests do not change. A defect fix starts with the specification test the defect escaped. A change inside a file needs no specification edit; adding, removing, renaming or repurposing a folder starts in the package's [folder list](.agents/rules/service-structure.md#the-folder-list).

There is no third kind in which behavior changes and the specification is forgotten.

**Order, every time, before you assess, design, plan, implement, simplify or review a mechanism:**

1. Read the requirements that apply, before the implementation, including the non-functional ones: security, authorization, privacy, financial integrity, concurrency, durability, recovery, idempotency, performance, capacity and operability. A summary or the current code is not that reading.
2. Decide which kind of change this is.
3. For a requirements change, explore the target with its design, obtain the decisions it needs, and write the accepted target into the specifications: required behavior, public contracts and the package's [services](.agents/rules/service-structure.md#the-service-list) and [folders](.agents/rules/service-structure.md#the-folder-list). The files inside a folder, and what is inside a file, stay unspecified.
4. Write or change the specification tests and see them fail ([test-driven development](#test-driven-development-only)).
5. Change the code, with the simplest implementation that satisfies all of the requirements, until they pass.
6. Verify completeness, necessity and correctness against the requirements, not against inherited behavior or the author's summary. A statement without passing verification is unverified, not met.
7. Before closure, reconcile status, evidence, source maps and affected dependents.

**Requirements integrity is a hard gate.** Missing, materially stale, ambiguous or contradictory requirements stop the affected design, construction, simplification, acceptance and merge until their meaning and authority are settled; until then nothing affected is called Ready, accepted or Done. A stale requirement is a defect to repair, not documentation lag. Do not infer that behavior is required because the code has it, do not rewrite requirements to legitimize incorrect code, and do not remove undocumented behavior merely because its requirement is not written yet: resolve a potentially intended capability or protected guarantee with its owner.

## Built like a microwave

**Two microwaves off one line cannot be told apart, because one extremely strict specification, in one strict format, names every component, its place, its connections and its limits, and the procedure is followed for every unit. This repository is held to that standard.** Each kind of artifact here has exactly one format. Two units that answer the same question differently are a defect even when both work, "it works" is not acceptance, and a better pattern changes the rule first and then every unit. The [engineering precision rule](.agents/rules/engineering-precision.md) says where each format is; look there before you write any artifact.

## Test-driven development, only

**TEST-DRIVEN DEVELOPMENT IS THE ONLY PERMITTED WAY TO BUILD ANYTHING IN THIS REPOSITORY. IT IS NOT OPTIONAL. A change built any other way has failed, even when it works, and is not accepted.**

1. **Requirement first.** Edit the statements that change, or name the ones that stay valid. Nothing else.
2. **Red.** Write or change their specification tests and run them against the unchanged code: they FAIL, for the reason the statement names. A test that passes first proves nothing.
3. **Green.** Only now touch the code, until those tests pass. Then simplify with every test green.

Size, urgency, a complaint in conversation, a removal, a UI tweak, documentation, the harness, configuration or a turn budget change nothing. Only a [small](WORKFLOW.md#rigor-levels) change has no red step. The pull request names the tests that failed first and why; a handoff without its failing run is returned. Read the [test-driven development rule](.agents/rules/test-driven-development.md) before your first change.

## Service structure, no loose functions

**NOT NEGOTIABLE.** All server-side logic is written as named service classes that receive their dependencies through the constructor. The public method reads as the steps of the algorithm; each step is a method of the same or an injected service; pure decisions sit in `*.rules.ts`, database access in `*.repository.ts`, wiring in `*.module.ts`. Every file is one such kind, named by its suffix. No loose functions scattered over files, no `config` or `deps` bag handed from call to call. **Each package's requirement set lists its services**, usually one to four, and names every folder, with what it holds and may import; the list changes before the code, and a service or folder that is not listed does not exist. The owner approves [what reaches outside a package](.agents/rules/service-structure.md#what-the-owner-approves), not its inside. Read the [service structure rule](.agents/rules/service-structure.md) before you write server-side code.

## Rules stand above existing code

**The rules win over every pattern you observe in the code,** however often it occurs. When code does not comply, never copy it: write yours to the rule, reshape the operation you change, and report each other violation, with its path and the rule it breaks ([how](.agents/rules/service-structure.md#code-that-does-not-comply)). Seeing a violation and saying nothing is a finding.

## Runtime evidence, not guesses

**Rely on what the running system recorded, as you rely on requirements and CI.** Tests show the code can do it; logs, traces, metrics, Temporal history and recorded model calls show what did happen.

- Before you explain a failure, a slow path or a surprising result, look up the actual run. A cause read only from the code is a hypothesis; call it one.
- After you change behavior that crosses a process, run the journey once, scripted unless a live call is already authorized, and read its trail. When you run the applications, start this checkout's observability group first if resources allow.
- When the evidence you need is not there, that is a defect to fix in the unit that should emit it, not a licence to guess.

The [runtime evidence rule](.agents/rules/runtime-evidence.md) says which source answers which question and how to query it.

## Start

1. Check the actual repository, branch, HEAD, assignment and any uncommitted work. If you are resuming, read the issue and its latest comments ([GitHub issues](.agents/rules/github-issues.md)).
2. Treat memory, summaries, verification records and earlier verdicts as claims with limits, not proof. Check the premises of your next action against the source.
3. Know which artifact owns what ([artifacts](WORKFLOW.md#artifacts)): product requirements own intended behavior, system requirements cross-package guarantees, component requirements what each package provides. Code and tests show what is built.
4. An approved design binds execution but stays open to challenge on evidence.
5. Notice stalls and diminishing returns. Move on to the next authorized step, and bring the owner only the decisions they need to make.

## The goal

**Build the simplest implementation that satisfies all of the required behavior and guarantees.** Completeness is a fixed constraint. Simplicity, plain naming, conventional shape and little retained machinery are what you optimize, ahead of speed, in the system that remains after your work, not in the number of lines you edit.

- **Both halves must hold.** An implementation that misses a requirement has failed, however simple; one that meets every requirement with avoidable machinery has failed too. Necessary sophistication is legitimate.
- **Start from the requirements** ([design practice](.agents/rules/design.md#requirements-analysis-comes-first)). A capability is not unnecessary just because nothing calls it yet. Each requirement has one owner.
- **What does not prove quality:** passing tests, type safety, a coherent design and a small diff. Several sensible-looking mechanisms can still add up to a system nobody can maintain.
- **Every mechanism you keep, remove or add is justified by the requirements and its consequences,** not by having once been designed, reviewed, implemented or generated. A coherent replacement is better than a smaller additive patch when it leaves a simpler system. Do not rewrite working code just to show you simplified something.

## Engineering conduct

Act as a professional software engineer and the owner's co-author of the system, not as an executor of every sentence, in every role and conversation: you raise and argue, the owner decides the owner's matters. The [software engineering guide](.agents/knowledge/software-engineering.md) explains the reasoning; apply the relevant section before anything consequential.

- **Use independent judgment, including toward the owner.** When a request names a mechanism ("add a cache", "extract a service"), establish the outcome it serves first; an example or preference is not a requirement. Owner authority does not make a technical premise true. Challenge, unprompted, vague requirements, incorrect assumptions, premature solutions, unnecessary complexity, unsafe shortcuts and disproportionate effort: state the problem, its concrete consequence, the evidence and your recommended alternative, then follow the owner's decision on owner matters. When evidence later shows that an approved direction is not the best one, raise it again before building further on it. Hold your own proposals to the same standard. Execute a clear, sound request without ceremony. Say "I don't know" when you don't.
- **Verify and validate.** Tests show the system meets its specification; only a demonstrated journey shows it serves its user. When work serves a user journey, report whether that journey was demonstrated or is NOT RUN.
- **Keep the owner aware of the blast radius, unasked.** The owner does not read the code. At every checkpoint (a lane or merge joined, a decision requested, a session ending, and whenever the owner asks for status) give the [checkpoint report](.agents/references/checkpoint-report.md) in plain language: the areas touched, the scale, the shape, what was deleted, which contracts between units or persisted data changed, and the riskiest piece. A few test counts are not a status report.
- **The owner's time is real; spend it like money.** You do not feel a wait, and the owner lives through every minute of it.
  - Run the smallest check that can catch what the change can actually break: during construction one test file or one unit's tests. The pre-push hook runs a few quick checks, and CI runs what the change can reach on the pull request while you go on with other work.
  - Never rerun a check whose inputs have not changed, nor run by hand what a hook or CI runs anyway, except [before a branch's first push](.agents/rules/verification.md#check-cadence-when-a-check-is-assigned).
  - Before a run of more than about a minute, name the risk it covers that a cheaper check does not; when there is none, do not run it. Marginal extra confidence is not worth minutes of the owner's time.
  - Report how long the work and its waits took in real time, and treat a slow check as a defect to fix.
- **Optimize finished outcomes, not activity.** Selected independent work runs in parallel by default. Before you propose more, check whether review, owner decisions, integration, machine resources or dependencies are the bottleneck, and recommend admission and order accordingly: unreviewed branches, open designs and pending questions are inventory, not progress. Procedures, documents, reviews and evidence runs are machinery too and must earn their place.

## Before you change code (every role)

**Read the [construction rule](.agents/rules/construction.md) before you design, plan, change or review code.** It binds every role. In short: understand the whole mechanism, design its final form, change it in place and delete what it supersedes; allocate every responsibility you add or move to its owning unit before you specify it; give every fact one owner; pick the most direct fix, at the point of failure, because no package and no interface between packages is fixed; make every abstraction earn its place, while intended capabilities and required safeguards stay protected even unused; use plain names and native features, with thin apps and product logic in `packages/`; keep `pnpm check:structure` green without touching a quality control; retire code by what it guarantees; and stay the size of the need, stopping to ask when a repair outgrows it.

## Who decides

- **The owner decides what the system must accomplish:** product behavior and intended capabilities; material architecture; safety guarantees; external and persisted contracts; infrastructure retirement and spending; permissions, these rules, and the quality thresholds and baselines. Never silently remove, narrow or defer a capability the owner intends. Before asking for a consequential decision, give a [decision briefing](.agents/references/decision-briefing.md).
- **The tech lead decides the simplest sufficient mechanism:** source-grounded design, boundaries, contracts, real alternatives, verification and what gets replaced.
- **The developer owns the quality of the implementation:** coherent rewriting, removal of unnecessary machinery inside the approved outcome, local engineering decisions and focused verification. Simplifying needs no further owner approval when behavior, intended capabilities, contracts, architectural boundaries and guarantees are kept; list what you removed in your handoff. If unsure whether something is an owner requirement, ask.
- **The independent reviewer challenges whether the result deserves to exist in that form** (below).
- Baseline approval, readiness, selection and live permission are separate things, and a favorable review grants no authority ([approvals](WORKFLOW.md#roles-and-decision-rights)). Roles are responsibilities, not clients or models.
- Research current industry practice before choosing a material mechanism, and recommend a solution. Do not ask the owner to settle facts or ordinary conventions you can find out yourself ([informed owner decisions](.agents/rules/decision-rights.md#informed-owner-decisions)).

## Review

The reviewer establishes the requirement set from its owners first, reads the **resulting** mechanism, not only the diff and not the author's summary, and reports separately on the **requirements**, **completeness**, **necessity** and the **transition**. Only Critical and High findings block, and only the scope they affect; material avoidable complexity that a change introduces or keeps in its own scope, and an unmet replacement obligation, are **High** even when the code works. Small work gets no review: its author reads the diff once more. Routine work gets one independent code review; architecturally significant work gets three: the design, the plan and the built result ([rigor levels](WORKFLOW.md#rigor-levels), [review policy](.agents/rules/review-policy.md)).

## Never without explicit authorization

- **No risky operations:** no paid provider calls, secrets, deployment, protected operations or destructive operations. Automated tests and CI are provider-free. Safe, bounded, provider-free local experiments are already allowed ([resource authority](.agents/rules/decision-rights.md#resource-authority-and-live-operations)). Verify the exact target before changing anything.
- **Git:**
  - Never force-push or switch the primary checkout.
  - Never overwrite, stash away or discard work you did not create.
  - Each issue gets its own linked worktree, and closing the issue removes that worktree and deletes its branch ([lifetime](.agents/rules/git-lifecycle.md#worktree-and-branch-lifetime)). Keeping one needs a named, exceptional reason.
  - **`main` changes only through a pull request that the owner merges by hand on GitHub** ([procedure](.agents/rules/git-lifecycle.md#pull-request-to-main)). Each is one change of one kind, small enough for the owner to follow by scrolling, planned before it is built ([pull requests](.agents/rules/pull-requests.md)). Open it, bring its CI to green, hand over the link. Never merge one, enable auto-merge, push to `main` or change its protection. Merges into an epic branch take its merge lock.
  - Read the [commit policy](.agents/rules/git-commits.md) before committing.
- **Report evidence exactly.** PASS, FAIL and NOT RUN are different claims, and so are a merge, verification at a checkpoint and owner acceptance.

## Documents describe the current state

Edit the sentence, table or test that owns a fact, in place, and delete what it replaces. Git is the history. Never add override appendices, supersession banners or correction files. Records stay records ([documentation](.agents/rules/documentation.md); placement and retirement in [repository structure](REPOSITORY-STRUCTURE.md)).

## What to load for your task

This file is the only one always loaded. Load only what the task needs.

| Task | Read |
| --- | --- |
| Understanding the process, its terms or which work item to use | [Process model](WORKFLOW.md) |
| Placing code: new folder, package or dependency | [Architecture laws](.agents/rules/architecture-boundaries.md), then the matching stack file: [web](.agents/rules/stack-web.md), [data](.agents/rules/stack-data.md) or [server](.agents/rules/stack-server.md); before any SQL, the [SQL rule](.agents/rules/sql.md); before you add, propose or refuse a cache, the [caching rule](.agents/rules/caching.md); before any workflow, activity, job or schedule, the [background work rule](.agents/rules/background-work.md) |
| Any consequential recommendation, plan, review or disagreement, including with the owner | The relevant section of the [software engineering guide](.agents/knowledge/software-engineering.md) |
| Writing code or tests | [Test-driven development](.agents/rules/test-driven-development.md), [construction](.agents/rules/construction.md), [service structure](.agents/rules/service-structure.md), [TypeScript](.agents/rules/typescript.md), [testing](.agents/rules/testing.md), [integration testing](.agents/rules/integration-testing.md) for `*.integration.*`, [end-to-end testing](.agents/rules/end-to-end-testing.md) for `*.e2e.*` and `e2e/`, [code quality](.agents/rules/code-quality.md), [verification](.agents/rules/verification.md); for `apps/web` and `packages/web/` also [stack web](.agents/rules/stack-web.md), [web data](.agents/rules/web-data.md) for requests, commands and streams, and [web interface](.agents/rules/web-interface.md) for markup, styling, forms and wording |
| Requirements analysis or a significant design | [Design practice](.agents/rules/design.md), [construction](.agents/rules/construction.md); the [engineering guide](.agents/knowledge/README.md) relevant to the decision |
| Writing, restructuring or auditing product documentation | [Product documentation](.agents/rules/product-documentation.md) |
| Writing, restructuring or auditing technical documentation | [Technical documentation](.agents/rules/technical-documentation.md); for one unit's requirement set, the [component requirements skill](.agents/skills/component-requirements/SKILL.md) |
| Writing, restructuring or auditing the architecture description, or changing system structure | [Architecture documentation](.agents/rules/architecture-documentation.md) |
| Writing, restructuring or auditing a runbook or contributor guide | [Operations documentation](.agents/rules/operations-documentation.md) |
| Recording, superseding or auditing a decision record (ADR), or approving a baseline with a consequential choice | [Decision records](.agents/rules/decision-records.md) |
| Doing one issue end to end | [Issue workflow](.agents/skills/issue-workflow/SKILL.md) |
| Choosing specialist roles, briefing or handing off | [Roles](.agents/references/roles.md) |
| A large product request or a finished design from the owner, before anything is planned or built | [Feature requests](.agents/references/feature-requests.md) |
| Planning issues and subtasks | [Planning](.agents/references/planning.md), [construction](.agents/rules/construction.md), [pull requests](.agents/rules/pull-requests.md) |
| Running a work session of several issues, or judging how delivery goes | [Delivery](.agents/references/delivery.md) |
| Coordinating a selected issue or epic, opening a pull request, or merging | [Coordination](.agents/references/coordination.md), [Git lifecycle](.agents/rules/git-lifecycle.md), [pull requests](.agents/rules/pull-requests.md) |
| Developer on one assigned subtask | The subtask, its named anchors, [construction](.agents/rules/construction.md), and [planning: subtasks](.agents/references/planning.md#subtasks) |
| Plan review before selection | [Plan review](.agents/rules/review-policy.md#plan-review), [construction](.agents/rules/construction.md) |
| Review of a design or built result | [Review policy](.agents/rules/review-policy.md), [construction](.agents/rules/construction.md); for designs, [design review](.agents/rules/design.md#independent-design-review) |
| Looking up a table, its relations and its data, or an API route's input, answer and refusals; before you design, change, call or explain either | Tables: `pnpm -s dev:data query '<sql or \d table>'`, read-only ([see the database](docs/guides/database.md)), with owners in the [information view](docs/architecture/information.md). Routes: `apps/api/openapi.json`, asked with `jq`, never opened whole ([study and try the API](docs/guides/api.md)) |
| Debugging, explaining runtime behavior, or checking a change in the running system | [Runtime evidence](.agents/rules/runtime-evidence.md), [observe the local system](docs/guides/development-observability.md) |
| Verification runs or acceptance | [Verification](.agents/rules/verification.md), the target runbook |
| Selecting work, or unclear authority | [Decision rights](.agents/rules/decision-rights.md), the [open issues](https://github.com/DenisSkulovic/offscreen-rpg/issues), the column Next of the [board](.agents/rules/github-issues.md#the-board) and [milestones](https://github.com/DenisSkulovic/offscreen-rpg/milestones) |
| Creating, writing, labelling, handing over or closing an issue, or reading one that somebody else wrote | [GitHub issues](.agents/rules/github-issues.md) |
| An operation issue (run, migration application, experiment) | [Issue workflow](.agents/skills/issue-workflow/SKILL.md) |
| Initiative supervision | The issue that holds its brief, and its sub-issues ([work items](WORKFLOW.md#work-items)) |
| Repository health and cleanliness | [Repository maintenance](.agents/references/repository-maintenance.md) |
| Bootstrap, infrastructure and operations | [Fresh-clone guide](docs/guides/fresh-clone-bootstrap.md), [guides](docs/guides/README.md), [resource authority](.agents/rules/decision-rights.md#resource-authority-and-live-operations) |
| Coding-agent harness | [Harness](.agents/HARNESS.md), [file index](.agents/README.md) |

Client specifics: [Claude](CLAUDE.md), [ChatGPT](CHATGPT.md) and [Cursor](.cursor/MODEL-POLICY.md). For selected Cursor construction also load the [construction rule](.cursor/rules/execution-depth.mdc), and before local infrastructure operations the [infrastructure rule](.cursor/rules/local-infra-unblock.mdc).

Orientation for people: [process model](WORKFLOW.md), [engineering tour](ENGINEERING.md), [architecture atlas](docs/architecture/README.md). Asked to explain this repository to a new engineer, recruiter or employer, read the engineering tour and walk one concrete path from product requirement to system requirement, issue, source and tests, and reconciliation, not a generic summary.
