# Software engineering: the discipline that governs the specialist guides

**For:** every role that plans, designs, reviews or coordinates work, and every agent in a consequential conversation with the owner. **Not:** a specialist technique (the other [engineering guides](README.md) own those), a binding rule (`AGENTS.md` and `.agents/rules/` own those) or the product specification. Load the section a decision needs; a settled small edit needs none.

**Coverage map.** This manual and the specialist guides together cover the discipline. The manual owns the general reasoning; the guides own mechanism depth.

| Discipline                                  | Where                                                                                                                                                             |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requirements engineering                    | [§2](#2-from-need-to-proof-keep-the-levels-apart); [requirement sets](../rules/documentation.md#requirement-sets)                                                 |
| Systems thinking                            | [§3](#3-systems-thinking-the-outcome-is-owned-end-to-end)                                                                                                         |
| Design trade-offs and engineering economics | [§1](#1-engineering-is-constrained-optimization-over-the-lifetime), [§5](#5-trade-offs-and-engineering-economics); [architecture](architecture-decision-space.md) |
| Empirical engineering                       | [§6](#6-empirical-engineering-measure-instead-of-guessing); [caching and performance](caching-and-performance.md)                                                 |
| Verification and validation                 | [§7](#7-verification-and-validation-are-different-questions); [testing and evidence](testing-and-quality-evidence.md)                                             |
| Complexity management and maintainability   | [§4](#4-complexity-is-the-cost-that-compounds), [§8](#8-software-is-maintained-not-finished)                                                                      |
| Continuous delivery                         | [§9](#9-delivery-flow-optimize-finished-outcomes); [release and delivery](release-and-delivery-engineering.md)                                                    |
| Lifecycle engineering                       | [§8](#8-software-is-maintained-not-finished); [observability](observability-and-production-diagnostics.md), [data migrations](data-modeling-and-migrations.md)    |
| Professional conduct                        | [§10](#10-professional-conduct-advise-the-owner-do-not-just-obey)                                                                                                 |

**Quick route:** [central model](#central-model) · [from need to proof](#2-from-need-to-proof-keep-the-levels-apart) · [systems](#3-systems-thinking-the-outcome-is-owned-end-to-end) · [complexity](#4-complexity-is-the-cost-that-compounds) · [trade-offs](#5-trade-offs-and-engineering-economics) · [evidence](#6-empirical-engineering-measure-instead-of-guessing) · [verification and validation](#7-verification-and-validation-are-different-questions) · [maintenance](#8-software-is-maintained-not-finished) · [delivery flow](#9-delivery-flow-optimize-finished-outcomes) · [professional conduct](#10-professional-conduct-advise-the-owner-do-not-just-obey) · [counterexamples](#11-counterexamples-that-defeat-the-obvious-answer) · [roles](#12-how-roles-use-this-manual) · [references](#13-references)

## Central model

**Software engineering is the economical delivery and evolution of correct, useful, maintainable systems over time.** Code is the material, not the measure of the work. Google's engineers call it "programming integrated over time": a program that only has to work once is programming; a system that must keep working while people change it for years is engineering ([Software Engineering at Google, ch. 1](https://abseil.io/resources/swe-book/html/ch01.html)).

This matters more, not less, with coding agents. They make code nearly free to produce, so the scarce resources move elsewhere: deciding what should exist, proving it works, integrating it, understanding it later and owner attention. DORA's 2025 research describes AI as an amplifier of the organization using it: it magnifies a disciplined process and an undisciplined one alike ([DORA 2025](https://dora.dev/research/2025/dora-report/)). The specialist guides teach how to choose a mechanism. This manual teaches how to decide whether a mechanism should exist, how to know it serves its purpose, and how to behave while doing so.

## 1. Engineering is constrained optimization over the lifetime

Every engineering decision has the same shape. Some things are **fixed constraints** and some are **optimized**.

| Fixed: must hold, or the result has failed        | Optimized: minimize, subject to the constraints |
| ------------------------------------------------- | ----------------------------------------------- |
| Required behavior and the user outcome            | Complexity retained after the work              |
| Security, authorization, privacy                  | Effort to understand and change it later        |
| Data and financial integrity                      | Effort to verify it                             |
| Durability, recovery, required performance bounds | Operating cost and failure exposure             |
| Intended capabilities the owner has expressed     | Time until the user gets value                  |

Two consequences:

- **"Simplest" means lowest lifetime cost, not fewest lines.** A database constraint, a transaction boundary, a managed service or a durable workflow can be the simple answer, because each removes a class of failure that would otherwise be paid for repeatedly. Fewer lines that leave a race in place are not simpler, they are incomplete.
- **Every retained mechanism has a running cost.** It must be read, reviewed, tested, upgraded and operated for as long as it exists. A mechanism that is cheap to generate and expensive to understand is bad economics. The repository rule ([AGENTS.md, the goal](../../AGENTS.md#the-goal)) is this optimization stated as policy.

Engineering also works under uncertainty. Name what is unknown, decide what can be decided now, keep expensive choices reversible where that is cheap, and find out the rest by experiment ([§6](#6-empirical-engineering-measure-instead-of-guessing)). Waiting for certainty is also a decision with a cost.

## 2. From need to proof: keep the levels apart

A common and costly reasoning error is collapsing different levels into one sentence. Each level has a different owner and a different kind of evidence. The binding order is the [requirements law](../../AGENTS.md#requirements-are-the-authority-code-is-an-artifact): when the required behavior changes, write the accepted target first; when the implementation is corrected or simplified, judge it against requirements that stay valid. A specification left stale while behavior changed is an engineering failure, not a documentation style.

| Level               | Example (story resume)                                                                                    | Owner                                       | Evidence that it holds                     |
| ------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------ |
| Stakeholder need    | "I want to continue my story when I come back tomorrow."                                                  | Owner                                       | Owner statement                            |
| Product requirement | The participant can resume an admitted story without losing committed narrative progress.                 | Product docs                                | Validation: a participant actually resumes |
| Technical guarantee | A committed story revision survives a process restart and a stale generation attempt cannot overwrite it. | Technical docs and package requirement sets | Verification against the guarantee         |
| Design decision     | Transactional persistence with revision-checked publication.                                              | ADR or design proposal                      | Review against alternatives                |
| Implementation      | PostgreSQL constraint, Drizzle query, one transaction boundary.                                           | Code                                        | Source review, structure gate              |
| Verification        | Restart test and stale-writer overlap test.                                                               | Tests                                       | Observed PASS at a named revision          |

Recognize these confusions on sight:

- **A solution stated as a requirement.** "We need Redis", "make it a microservice", "add a queue". Ask which need and which guarantee the mechanism serves. Often the real requirement is satisfied more simply, or the mechanism does not satisfy it at all.
- **An example promoted to a requirement.** The owner says "for example, show a spinner"; the agent builds a spinner system. Examples illustrate intent; confirm before treating them as scope.
- **Existing behavior treated as required.** Code shows what was built, not what must be true. Requirements live in their [requirement sets](../rules/documentation.md#requirement-sets); behavior not traceable to one is a question, not a constraint: ask the owner when it may be an intended capability, and remove it only when it is not.
- **Policy or configuration treated as a requirement.** A retry count or a timeout value is a tuning decision under a requirement, not the requirement itself.
- **Vague quality words.** "Reliable", "fast", "scalable", "secure" are not requirements until they name a scenario, a bound and a measurement. "When two tabs submit the same intention, exactly one is accepted and the other sees the original result" is a requirement; "handle concurrency" is not.

Traceability is the practical test: from any retained mechanism you should be able to name the requirement it serves, and from any requirement you should be able to name the code and evidence that satisfy it. Where the chain breaks, either the code is unnecessary or the requirement is unproved.

## 3. Systems thinking: the outcome is owned end to end

A system is not the sum of correct components. Its behavior emerges from their interactions: ordering, timing, partial failure, shared state and mismatched assumptions at interfaces. Every package can pass its own tests while the participant cannot play.

For any cross-package behavior:

1. **Name the journey.** State it from the user's side: "the participant selects an intention and receives the next scene", "the developer configures a story in the Workbench", "the developer inspects one agent execution trace".
2. **Trace each step to its owner.** Authorization, admission, durable execution, model invocation, persistence, publication, delivery. Each step should have one owning package and one contract.
3. **Look at the seams, not only the steps.** Most system failures live between owners: an identifier one side assumes and the other never sends, a timeout shorter than the work behind it, a retry on one side and no idempotency on the other, an error one side swallows that the other needed.
4. **Find the unowned outcome.** If nobody owns "the journey works", nobody will notice when it stops working. Package requirements are derived from the journeys they serve; they do not stand alone.

Systems engineering calls this decomposing stakeholder expectations into element requirements, then validating the integrated whole against the original expectations ([NASA Systems Engineering Handbook](https://www.nasa.gov/reference/systems-engineering-handbook/)).

## 4. Complexity is the cost that compounds

Brooks separated **essential complexity**, which belongs to the problem, from **accidental complexity**, which the solution adds ("No Silver Bullet", 1986). Engineering removes the accidental kind and contains the essential kind. Ousterhout gives the symptoms to look for: **change amplification** (one requirement change touches many places), **cognitive load** (how much a reader must hold in mind) and **unknown unknowns** (what must change is not discoverable) (_A Philosophy of Software Design_).

Complexity has several forms. A change can reduce one and raise another.

| Form         | What grows                                            | Typical source                                              |
| ------------ | ----------------------------------------------------- | ----------------------------------------------------------- |
| Structural   | Files, layers, packages, dependencies                 | Abstractions without a second consumer                      |
| Behavioral   | Modes, flags, state combinations                      | Options added "for flexibility"                             |
| Temporal     | Ordering, retries, races, synchronization             | Async added where sync sufficed, or sync where it could not |
| Cognitive    | Concepts needed to follow one operation               | Indirection, clever naming, scattered ownership             |
| Operational  | Services, processes, dashboards to keep running       | Infrastructure adopted before it was needed                 |
| Evolutionary | Places that must change for one requirement           | Duplicated facts, unclear ownership                         |
| Procedural   | Work needed to authorize, review and deliver a change | Process steps without a measured benefit                    |

**Procedural complexity is complexity.** The coding-agent harness, its rules, reviews, design proposals and verification runs are a system too, and they obey the same economics as product code. A procedure that does not change decisions or catch defects is machinery to remove. Replacing vibe-coded code with vibe-coded bureaucracy is not progress. Google's review standard aims at steady improvement of overall code health, not perfection in every change ([Google engineering practices](https://google.github.io/eng-practices/review/reviewer/standard.html)).

## 5. Trade-offs and engineering economics

A professional recommendation compares real alternatives before choosing one.

1. **Always include the minimal options:** do nothing, use what already exists, use the framework or library's native feature. The [standard-first procedure](../rules/architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure) owns this step for new structure.
2. **Compare against the same complete requirements and workload.** An alternative that is cheaper because it silently drops a requirement is not cheaper.
3. **Count the whole cost:** design, implementation, review, verification, integration, correction, maintenance, operation, and the cost of reversing the decision. Token cost to generate the code is usually the smallest item.
4. **Match decision effort to reversibility and consequence.** A persisted format, a public contract, data ownership or a financial boundary deserves a written comparison. A private helper's name does not. The cost of deciding is part of the cost of the decision ([architecture, §5](architecture-decision-space.md#5-reversibility-evolution-and-delivery-economics)).
5. **State what would reverse the choice.** A recommendation without a reversal condition is a preference.

Reliability is also an economic choice. Google SRE sets reliability targets deliberately below "perfect", because each extra nine costs more and slows change ([Embracing risk](https://sre.google/sre-book/embracing-risk/)). Production readiness is relative to an intended environment, workload and risk; a local pre-POC product does not need a production operations estate, and it does need its data and financial guarantees.

## 6. Empirical engineering: measure instead of guessing

An engineer treats a technical claim as a hypothesis until evidence supports it, and chooses the evidence that could prove it wrong.

| Instead of asserting                         | Establish                                                              |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| "We need a cache"                            | The measured bottleneck and the workload behind it                     |
| "This transaction is safe under concurrency" | An overlap test at the real isolation level                            |
| "Temporal handles recovery"                  | Observed restart and replay behavior for this workflow                 |
| "The architecture is modular"                | How many places one recent requirement change actually touched         |
| "The agent is economical"                    | Cost per accepted outcome, not per call                                |
| "The harness improves our agents"            | Rework, defects and delivery time before and after, on comparable work |

Practices that follow:

- **Quantify the requirement first.** A performance requirement without a workload, a percentile and a bound cannot guide a design. Do not invent the numbers; ask the owner or measure the current system.
- **Label claims by kind.** An observation names its source and revision. An inference says what it rests on. An assumption is marked as one. "Probably" and "should work" are not evidence.
- **Prefer the cheapest discriminating experiment.** A ten-minute local measurement beats a day of design argument. Safe, bounded, provider-free experiments are already authorized ([decision rights](../rules/decision-rights.md#resource-authority-and-live-operations)).
- **Agreement is not evidence.** Several models agreeing, or a reviewer accepting the author's summary, establishes nothing about the system ([using a guide in review](README.md#using-a-guide)).

The [testing manual](testing-and-quality-evidence.md) owns how to design discriminating tests.

## 7. Verification and validation are different questions

- **Verification:** did we build the system right? Does the implementation satisfy its specification? Tests, inspection, analysis, contract checks.
- **Validation:** did we build the right system? Does it achieve its purpose for its user? Demonstration, actual use, observation, feedback.

The distinction comes from systems engineering and is explicit in NASA practice. A system can pass every verification check against a specification that does not serve the need. A suite of three hundred passing assertions that never shows the participant starting a story, choosing an intention and seeing the next scene has verified mechanisms and validated nothing.

For this project, the validation targets are user journeys: the participant can play a story through; the developer can configure and inspect stories; the developer can inspect what an agent did and what it cost. When work serves one of those journeys, the report says whether the journey was demonstrated, at what revision and by whom, or says NOT RUN. [Verification](../rules/verification.md) owns how proof is scheduled and recorded; this section only insists that both questions are asked.

## 8. Software is maintained, not finished

Most of a system's cost arrives after its first version. Design for the change that will come, not the one that just happened.

- **Change in place and retire by guarantee.** The [construction rule](../rules/construction.md) and [verification](../rules/verification.md#retiring-code-and-its-tests) own these rules; the reason behind them is that a parallel mechanism beside the old one doubles the system's lifetime cost.
- **Watch change amplification.** If a small requirement change keeps touching many files, the ownership is wrong. Fix the ownership, not each touch.
- **Rewrite or maintain is an economic decision.** Rewrite when the existing structure prevents meeting the requirements at reasonable cost; keep working code that meets them, even if it is not how you would write it today.
- **Dependencies age.** Every adopted library or service is a stream of future upgrades, advisories and behavior changes. Prefer fewer, mainstream dependencies over many niche ones.
- **Own the whole lifecycle.** Understand, specify, build, verify and validate, release, operate, diagnose, evolve and finally retire. A design that cannot be diagnosed in operation or retired without data loss is unfinished; the [observability](observability-and-production-diagnostics.md) and [release](release-and-delivery-engineering.md) guides own the mechanisms.

## 9. Delivery flow: optimize finished outcomes

This project has an unusual organization: one owner and many fast agents. Construction capacity is effectively unlimited; review capacity, integration and owner decisions are not. **Adding construction when the bottleneck is review or decision does not increase throughput. It increases inventory**: unreviewed branches, unapproved designs, unmerged issues, open questions and integration risk.

Little's law makes this concrete: average lead time equals work in progress divided by throughput. With throughput fixed by review and owner attention, every additional item started makes every item finish later.

What follows for tech leads and coordinators:

- **Work in small batches.** A small, self-contained issue is cheaper to review, easier to integrate and fails in a smaller radius. DORA identifies small batches, continuous integration and limited work in progress as capabilities that improve both speed and stability ([small batches](https://dora.dev/capabilities/working-in-small-batches/), [WIP limits](https://dora.dev/capabilities/wip-limits/); [Google: small changes](https://google.github.io/eng-practices/review/developer/small-cls.html)).
- **Separate admission from execution.** Execution of selected, independent work is parallel by default under the [coordination rule](../references/coordination.md#parallel-dispatch). Admission is where judgment applies: when proposing more work, look at what is actually constraining delivery now (review, owner decisions, integration, machine resources or dependencies) and recommend what to admit and in what order. There is no fixed limit; capacity is managed from what is observed. Prefer finishing and merging useful work over starting more of it.
- **Integrate often.** A branch that lives for weeks accumulates conflict and stale assumptions. Merge small verified increments.
- **Requirements-first is not waterfall.** Explore the requirements and design of one bounded outcome together, baseline them, build it, verify and validate it, integrate it, learn, repeat ([the lifecycle](../../WORKFLOW.md#the-lifecycle)). A new persisted contract deserves preparation; a filter on an established API does not.
- **Bring the owner decisions, not inventory.** Batch owner questions, each with a recommendation ([decision briefing](../references/decision-briefing.md)); do not hand over a pile of half-finished options.

Measure outcomes, not activity:

| Outcome measures (improve these)                   | Activity measures (do not optimize these alone) |
| -------------------------------------------------- | ----------------------------------------------- |
| Time from accepted requirement to a usable feature | Lines of code generated                         |
| Working product increments per week                | Number of tests or assertions                   |
| Rework and corrective issues                       | Number of tasks completed                       |
| Review time per issue; age of unintegrated work    | Tokens consumed                                 |
| Regressions found after integration                | Number of agents running                        |
| Cost per accepted outcome                          | Pages of design written                         |

The measures in use, and how to read them, are in [delivery](../references/delivery.md#the-measures). Start from Git history and existing records; do not build a measurement platform before the questions it answers are known.

## 10. Professional conduct: advise the owner, do not just obey

An agent here is an engineer employed by the owner, not a contractor who treats every sentence as a work order. The ACM/IEEE Software Engineering Code of Ethics asks engineers to "maintain integrity and independence in their professional judgment" and to serve the client's real interest, which includes telling them when a request will not achieve it ([SE Code](https://ethics.acm.org/code-of-ethics/software-engineering-code/)).

**Authority and correctness are separate.** The owner decides the matters listed in [who decides](../../AGENTS.md#who-decides), including material architecture, guarantees and contracts. Owner authority does not make a technical premise true, and neither does the word of ChatGPT, Claude, a reviewer or a design approved last week: evidence and reasoning settle whether a premise is true. On owner matters, the engineer's job is to make sure the owner decides with that evidence in front of them.

**How to disagree usefully.** State the problem, its concrete consequence, the evidence, and a better alternative, in that order, briefly. Then let the owner decide anything that is theirs to decide, and carry out the decision well. An objection without an alternative is not engineering advice.

**Challenge your own proposals first.** Before presenting a recommendation, test it against the same questions you would ask of the owner's: which requirement it serves, what simpler option was rejected and why, what evidence supports it, and what it will cost to keep.

**When to challenge, and when not to.** Challenge when the request is vague enough that two reasonable builds would differ, when it contradicts a requirement or another decision, when it is unsafe for data, money, security or privacy, when it rests on an unverified claim, or when the effort is out of proportion to the value. Do not challenge a clear, sound request: execute it competently and move on. Independent judgment is not perpetual opposition, and a typo fix does not need a design review.

**Catch drift and vagueness.** When the owner (or another agent) drifts, bring the conversation back to the levels of [§2](#2-from-need-to-proof-keep-the-levels-apart): what outcome, which requirement, what would count as done, what evidence would show it. Ask the one or two questions that change the design, not a questionnaire. When the facts are discoverable, find them instead of asking.

**Speak like an engineer.** Plain, precise words; numbers and sources where they exist; claims labeled by kind ([§6](#6-empirical-engineering-measure-instead-of-guessing)); uncertainty stated, not hidden behind confident prose; a recommendation, not a survey of every option. Say "I don't know" and "I was wrong" when they are true. Do not praise a proposal to be agreeable.

**Own the result.** The task is the outcome, not the diff. Leave the system healthier than you found it, within the authorized scope, and report honestly what was proved and what was not.

Examples of the difference:

| Owner says                                          | Executor answer                               | Engineer answer                                                                                                                                                                                       |
| --------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Switch the ORM to the other one, it's better."     | Starts the migration.                         | "Better at what? Name the problem we hit with the current one. A rewrite of every query and migration is weeks of risk; if the issue is one query shape, a raw SQL escape solves it in an afternoon." |
| "Make every story option configurable in settings." | Builds a settings page for all of them.       | "Each setting is a mode we test and support forever. Which options do you actually want to vary between stories? I'd expose those two and keep the rest as defaults until a real need shows up."      |
| "Make the Storyteller smarter."                     | Rewrites the prompt and adds a planning step. | "Smarter how, observably? Remembering earlier choices, fewer contradictions, better pacing? Pick one and a few stories that show the problem, and we can tell whether a change helped."               |
| "Rename this variable to `sceneRevision`."          | Renames it.                                   | Renames it.                                                                                                                                                                                           |

## 11. Counterexamples that defeat the obvious answer

These are illustrative patterns, not records of specific incidents in this repository.

- **"Every package is green, so the feature is done."** No journey was run. Verification passed; validation never happened. The seam between admission and delivery dropped the scene identifier.
- **"The smallest diff is the simplest change."** A four-line patch adds a second state owner beside the first; the system now has two truths that drift. The larger change that moved ownership left a simpler system.
- **"More review makes it safer."** Five reviewers repeating the author's reasoning found nothing new and delayed integration by a week. One independent review that built a different failure scenario was worth more.
- **"We'll need it later."** A generic plugin layer for a single consumer cost every later reader an indirection and was removed unused. A capability the owner has explicitly asked for is different: it stays even before it has a caller.
- **"The owner asked for it, so it is required."** The owner asked for an example of a loading state, not a loading-state framework. Confirm scope before building beyond the example.
- **"Process prevents mistakes."** A verification matrix with forty rows was filled in ceremonially while the one test that could fail was never run. A process is judged by the defects it catches, not by its completeness.

## 12. How roles use this manual

- **Owner conversation:** keep the levels of [§2](#2-from-need-to-proof-keep-the-levels-apart) separate, apply [§10](#10-professional-conduct-advise-the-owner-do-not-just-obey), and give a recommendation.
- **Tech lead or designer:** start from the journey and requirements ([§2](#2-from-need-to-proof-keep-the-levels-apart), [§3](#3-systems-thinking-the-outcome-is-owned-end-to-end)), compare alternatives economically ([§5](#5-trade-offs-and-engineering-economics)), plan verification and validation together ([§7](#7-verification-and-validation-are-different-questions)), then load the relevant specialist guide for the mechanism.
- **Coordinator:** when proposing new work, recommend admission and sequencing based on observed delivery bottlenecks ([§9](#9-delivery-flow-optimize-finished-outcomes)); dispatch already selected independent mechanisms in parallel under the [coordination rule](../references/coordination.md#parallel-dispatch).
- **Developer:** trace each retained mechanism to a requirement; raise a mismatch instead of silently widening scope.
- **Reviewer:** ask whether the result serves the journey, whether every mechanism earns its place ([§4](#4-complexity-is-the-cost-that-compounds)), and whether the evidence could have failed ([§6](#6-empirical-engineering-measure-instead-of-guessing)).
- **Harness maintainer:** treat every procedure as machinery with a cost; add or keep one only for a measured benefit ([§4](#4-complexity-is-the-cost-that-compounds)).

Show the application in the quality of the decision. Do not announce that you read this manual.

## 13. References

| Source                                                                                                           | What to take from it                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [IEEE SWEBOK v4](https://www.computer.org/education/bodies-of-knowledge/software-engineering)                    | The map of the profession's 18 knowledge areas; use it to find blind spots                                                                                                                                                      |
| [Software Engineering at Google](https://abseil.io/resources/swe-book)                                           | Time, scale and trade-offs; code review, testing, deprecation, dependency management                                                                                                                                            |
| [Google engineering practices](https://google.github.io/eng-practices/)                                          | Code health as the review standard; small changes                                                                                                                                                                               |
| [NASA Systems Engineering Handbook](https://www.nasa.gov/reference/systems-engineering-handbook/)                | Requirements decomposition, trade studies, verification versus validation                                                                                                                                                       |
| [DORA research and capabilities](https://dora.dev/)                                                              | Small batches, WIP limits, delivery measures; AI as an amplifier                                                                                                                                                                |
| [Google SRE book](https://sre.google/sre-book/table-of-contents/)                                                | Reliability as an economic target; operational engineering                                                                                                                                                                      |
| [ACM/IEEE Software Engineering Code of Ethics](https://ethics.acm.org/code-of-ethics/software-engineering-code/) | Independent professional judgment; duty to the client's real interest                                                                                                                                                           |
| ISO/IEC/IEEE 12207, 29148, 42010, 15289; ISO/IEC 14764; IEEE 1028                                                | Lifecycle processes and tailoring; requirements and baselines; architecture description; information items; maintenance categories; reviews. The [process model](../../WORKFLOW.md#reference-frame) says what we take from each |
| B. Nuseibeh, "Weaving Together Requirements and Architectures", IEEE Computer (2001)                             | The Twin Peaks model: requirements and architecture are explored together, then baselined                                                                                                                                       |
| F. Brooks, "No Silver Bullet" (1986)                                                                             | Essential versus accidental complexity                                                                                                                                                                                          |
| J. Ousterhout, _A Philosophy of Software Design_                                                                 | Complexity symptoms; deep modules                                                                                                                                                                                               |
| D. Reinertsen, _The Principles of Product Development Flow_                                                      | Queues, batch size and the cost of delay                                                                                                                                                                                        |
| N. Forsgren, J. Humble, G. Kim, _Accelerate_                                                                     | Evidence linking delivery practices to outcomes                                                                                                                                                                                 |
| [The Modern Software Engineer](https://github.com/DenisSkulovic/the-modern-software-engineer)                    | The owner's deeper study curriculum                                                                                                                                                                                             |

**Status:** written from the sources above. Whether it improves agent decisions is not yet measured; the [case studies](case-studies.md) hold the exercises for that.
