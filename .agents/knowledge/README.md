# Engineering guides for coding agents

**For:** designers, tech leads, developers, reviewers, test strategists and coordinators. **Not:** an AI that is part of the product, and not a replacement for the product and technical specifications.

A capable coding model can explain an engineering trade-off _when challenged_ and still deliver its first convenient answer without considering it. These guides bring the professional design space forward before the first recommendation: mental models, legitimate approaches, when and why to choose each, interacting constraints, implementation techniques, change costs, failure mechanisms and evidence. They are meant to shape the initial recommendation, not only to help debug a poor one later.

## Recognition before depth

For a consequential design or review, or a material unresolved planning or verification concern, identify the actual decision and its cross-boundary interactions before the first recommendation. The questions below are cues, not project facts or a required checklist. Pick the relevant sections, not every link in a row. One or two guides are an economical start, not a ceiling or a minimum. A settled small edit needs none. A developer on a planned subtask receives the decided invariants and verification, not a rediscovery of the architecture.

| Decision signal | Recognition questions | First depth / adjacent depth |
| --- | --- | --- |
| A request names a mechanism before an outcome, or is vague about what done means | Which need and requirement does it serve? What would count as done, and what evidence would show it? Is it an example, a preference or a requirement? | [Levels from need to proof](software-engineering.md#2-from-need-to-proof-keep-the-levels-apart), [professional conduct](software-engineering.md#10-professional-conduct-advise-the-owner-do-not-just-obey) |
| Behavior that crosses packages, or a claim that a feature is done | Which user journey does it serve? Who owns each step and each seam? Was the journey demonstrated, or only its parts tested? | [Systems thinking](software-engineering.md#3-systems-thinking-the-outcome-is-owned-end-to-end), [verification and validation](software-engineering.md#7-verification-and-validation-are-different-questions) |
| Planning several issues, parallel agents, or a new process, review or harness step | Where is the bottleneck: construction, review, integration or owner decisions? Could an open item be finished instead? What defect would the new step catch? | [Delivery flow](software-engineering.md#9-delivery-flow-optimize-finished-outcomes), [procedural complexity](software-engineering.md#4-complexity-is-the-cost-that-compounds) |
| New module, service, abstraction, replacement or extraction | What quality attribute is changing? Who owns state/decision? What change or deployment coupling moves? Can a smaller boundary suffice? | [Architecture patterns](architecture-decision-space.md#2-architectural-patterns-solve-different-problems), [coupling](architecture-decision-space.md#3-ownership-cohesion-and-change-coupling), [change economics](architecture-decision-space.md#5-reversibility-evolution-and-delivery-economics) |
| Concurrent writers, shared allowance, durable state | Which record/predicate is authoritative? What can change between read and write? Are absent rows, stale workers or external effects involved? | [Concurrency control](durable-operations.md#2-choose-concurrency-control-from-the-invariant), [identity and time](data-modeling-and-migrations.md#3-model-invariants-relationships-and-time) |
| Queue, workflow, timeout, external effect | Which intent, attempt and result record survive restart? What if remote outcome is unknown? Can duplicates, stale completion or costs violate the invariant? | [Async patterns](durable-operations.md#4-synchronous-async-and-workflow-patterns), [external protocols](durable-operations.md#5-third-party-protocols-are-products-to-maintain), [resource governance](security-and-trust.md#6-abuse-control-and-resource-governance) |
| Data shape, history, migration or persistence choice | What is truth vs projection? What query and retention patterns matter? Can old/new readers and writers coexist? | [Representation](data-modeling-and-migrations.md#2-choose-how-facts-are-represented-and-owned), [online schema change](data-modeling-and-migrations.md#5-online-schema-evolution-is-a-multi-version-protocol), [release compatibility](release-and-delivery-engineering.md#4-progressive-rollout-and-mixed-version-compatibility) |
| Public API, streaming, integration, transport | What does the response promise? What about reconnect, ordering, proxy buffering, retry amplification, deadlines, backpressure and authority? | [Method/status/retry](api-and-network-contracts.md#3-method-status-identity-and-retry-semantics), [proxy](api-and-network-contracts.md#5-networks-proxies-and-caches-are-part-of-the-system), [delivery shapes](api-and-network-contracts.md#6-communication-and-delivery-shapes) |
| Privacy, account, privilege, tool use, external content | Who may act on which object? What inputs are hostile? Which data leaves trust boundary? How is resource use bounded? | [Trust boundary](security-and-trust.md#1-model-assets-actors-and-trust-boundaries), [tenant isolation](security-and-trust.md#2-authentication-authorization-and-tenant-isolation), [content trust](security-and-trust.md#4-data-code-and-external-content-have-different-trust-levels) |
| Latency, throughput, caching, resource pressure | Is the bottleneck measured? What workload/peak matters? What freshness/identity promise changes? What happens during restart, saturation or invalidation? | [Bottleneck](caching-and-performance.md#2-identify-the-bottleneck-before-changing-the-architecture), [freshness](caching-and-performance.md#4-freshness-invalidation-and-race-design), [capacity](observability-and-production-diagnostics.md#4-understand-latency-capacity-and-queueing) |
| UI state, forms, user commands, async display | Who owns each state and lifecycle? What does pending mean? Can old responses, retries or rollback misrepresent committed truth? | [State ownership](frontend-state-and-async.md#1-state-inventory-before-library-choice), [races](frontend-state-and-async.md#3-races-can-break-update-authority-and-display-consistency), [optimism](frontend-state-and-async.md#5-mutations-and-optimism-are-temporary-claims) |
| User experience, information hierarchy, visual direction | What is the next meaningful action? What tone and layout alternatives exist? What are keyboard, focus, motion and responsive consequences? | [Visual thesis](interface-design-craft.md#1-form-a-visual-thesis), [pattern choice](interface-design-craft.md#2-select-the-right-interface-pattern), [accessibility](interface-design-craft.md#5-behavior-feedback-and-accessibility) |
| Incident, monitoring, ambiguous progress or readiness | What observation distinguishes rival explanations? What identity correlates attempts across boundaries? Which metrics are missing or misleading? | [Signals](observability-and-production-diagnostics.md#2-choose-logs-metrics-traces-and-profiles-for-different-jobs), [correlation](observability-and-production-diagnostics.md#3-track-one-business-operation-across-boundaries), [telemetry limits](observability-and-production-diagnostics.md#5-design-telemetry-with-semantic-meaning-and-limits) |
| Artifact build, deployment, rollout, rollback | Which immutable artifact/config is running? What remains after rollback? Which mixed versions, effects and migrations constrain recovery? | [Provenance](release-and-delivery-engineering.md#3-build-provenance-identity-and-environment), [rollback](release-and-delivery-engineering.md#6-rollback-is-a-business-and-data-protocol) |
| New guarantee, experiment, evaluation or disputed claim | Which evidence could falsify it? Does the test model the actual boundary? What samples, negative cases and alternative explanations matter? | [Claim boundary](testing-and-quality-evidence.md#1-the-test-must-match-the-claim), [fault sequences](testing-and-quality-evidence.md#5-concurrency-fault-injection-and-sequence-coverage), [nondeterminism](testing-and-quality-evidence.md#7-coverage-statistics-and-nondeterministic-components) |
| A feature that a language model runs: its prompt, tools, model, evaluation or a claim about its behavior | What does the model read, and which part owns this behavior? Is it a guarantee for code or a rate to measure? Which fixed cases, trials and checked grader could show the claim false? | [What the model reads](ai-agent-engineering.md#1-everything-the-model-reads-is-the-program), [evaluation](ai-agent-engineering.md#5-evaluation-is-a-process-before-it-is-a-tool), [agents](ai-agent-engineering.md#7-what-is-different-about-an-agent) |

## Guide index

| When the decision or review concerns… | Read | What it brings that a generic checklist misses |
| --- | --- | --- |
| Any consequential engineering judgment: requirements, system behavior, trade-offs, evidence, delivery flow, conduct with the owner | [Software engineering](software-engineering.md) | The discipline that governs the specialist guides: levels from need to proof, systems thinking, lifetime economics, verification versus validation, flow and professional judgment |
| Cross-component architecture, modularity, service boundaries, patterns, technology selection | [Architecture decision space](architecture-decision-space.md) | Layers vs slices vs ports/adapters vs DDD vs modules/microservices; why each exists, selection criteria, reversibility and change cost |
| Visual/interaction design, interface personality, typography, hierarchy and UI critique | [Interface design craft](interface-design-craft.md) | Visual direction, competing layouts, user attention, responsive composition, design-system trade-offs and actual rendered review |
| React and Next.js state, data fetching, transitions, stale replies, cache identities, forms | [Frontend state and asynchronous UI](frontend-state-and-async.md) | State ownership, local/URL/server/query-cache options, effect lifetimes, competing update strategies, races and evidence |
| PostgreSQL/Drizzle operations, jobs, Temporal, outbox, transactions, external effects, retry, multi-tenant boundaries | [Durable operations and concurrent state](durable-operations.md) | Data storage/query choices, transactions/locks, caches, sync vs async, workflows, external integrations, operations and evidence |
| API contracts, HTTP, network/proxy semantics, pagination, streaming and compatibility | [API and network contracts](api-and-network-contracts.md) | REST/RPC/GraphQL choices, status/retry meaning, versioning, caching, transport and client/server compatibility |
| Authentication, tenant permissions, privacy, public tools or expensive/unsafe operations | [Security and trust boundaries](security-and-trust.md) | Threat boundaries, authn/authz choices, browser protections, secrets, least privilege, abuse/resource governance |
| Designing meaningful tests, E2E journeys, quality gates or the claim a test may make | [Testing and quality evidence](testing-and-quality-evidence.md) | Test boundary selection, doubles, deterministic ordering, property-based/fault tests, flaky E2E, quality claims |
| A prompt, tool, skill, model or context rule of a model-backed feature; its evaluation, judges, experiments and observation | [AI agent engineering](ai-agent-engineering.md) | Code or registry for prompts, tool design for a reader that cannot ask, graders and their calibration, outcome against path, trials, recorded answers, hostile text, model changes |
| Instrumentation, latency, incidents, trace design, SLOs or recovery | [Observability and production diagnosis](observability-and-production-diagnostics.md) | Logs/metrics/traces/profiles, correlation, resource costs, sampling and alert/rollback choices |
| Data entities, SQL/JSON/immutable sources, constraints, query design and migration | [Data modeling and online migrations](data-modeling-and-migrations.md) | Identity, normalization, history, query access, online DDL, backfills and compatibility choices |
| Slow/costly reads, Redis/CDN, frontend performance, throughput or invalidation | [Caching and performance](caching-and-performance.md) | Bottleneck diagnosis, cache options, consistency, stampede, resource and change economics |
| Build/deploy, hosted releases, rolling versions, configuration, rollback | [Release and delivery engineering](release-and-delivery-engineering.md) | Artifact identity, delivery alternatives, app/schema/worker compatibility, exposure and operational recovery |
| Practising or evaluating design judgment with these guides | [Case studies](case-studies.md) | Fictional design exercises with deceptively easy briefs and the hidden constraints that reverse a plausible first design |

The guides are **portable expertise**, not system requirements. Product, system and component requirements live where the [project page](../project/PROJECT.md#places) says ([artifacts](../../WORKFLOW.md#artifacts)); code and tests show what is built. If a guide recommends a different pattern from an accepted specification, compare the alternatives and raise the conflict. A guide never silently rewrites the specification.

## Using a guide

For a **consequential** decision:

1. Name the decision, its product and technical requirement owners, **the plausible solution families and the constraints that might change the answer**. Failure risk is one dimension, not the organizing principle.
2. Read one relevant section first. Expand to another section or guide when a material interaction warrants it. Do not load unrelated guides.
3. Use the section's design space, selection criteria, interactions and failure examples to build or challenge the proposal. Do not copy a checklist into the answer.
4. State the result briefly: options actually compared → decisive constraints and interactions → preferred choice and why → what would reverse it → the minimum evidence that would show it is right. Include risks where relevant, not as the only output. Show the guide's effect in the quality of the decision; do not announce that you read it.
5. When work is delegated, carry the decided invariants and negative cases into the subtask ([planning](../references/planning.md#subtasks)). The developer need not reload the guide when those decisions are settled; an independent reviewer consults the relevant guide independently.

For a small local edit, no guide is needed. For a race, database migration, cross-tenant cache, retry or provider-side effect, omitting the relevant domain knowledge is a design risk.

**In review,** do not accept "the author already checked races" as evidence. Construct a failure scenario **different** from the author's happy path, check whether the protection acts at the **correct boundary** (UI render vs server write, SQL row vs absent predicate, delivery vs business effect, provider timeout vs committed external state), and report a specific finding or a reasoned no-finding with a source anchor and a discriminating test. Several reviewers repeating one line of reasoning are not independent evidence ([review policy](../rules/review-policy.md#what-every-review-checks)).

**In test design,** start from the specification, not from tests that already pass, and design each test so that it **would fail** for a likely wrong implementation ([testing and quality evidence](testing-and-quality-evidence.md#1-the-test-must-match-the-claim)).

## How guides relate to the rest of the harness

| Artifact | Main job | Loaded |
| --- | --- | --- |
| `AGENTS.md` | Binding entry and universal boundaries | Always |
| [WORKFLOW.md](../../WORKFLOW.md) | Process model, roles, work items and terms | When process matters |
| `.agents/rules/`, `.agents/references/`, `.agents/stacks/<name>/`, `.agents/project/` | How to do the work | When the task triggers them |
| `.agents/skills/*/SKILL.md` | Which procedure to follow for a task | When the task matches the skill |
| **These guides** | Mechanistic expertise, known traps, counterexamples and alternatives | Only the relevant domain |
| Product, system and component requirements | Binding product intent, system guarantees and component contracts | Relevant owner before a consequential change |
| Tests, runtime evidence | What was actually verified | During and after the work |

A skill may point to a long guide; the guide stays out of startup context until a question needs it. Keep references **one hop from the skill**, not behind a chain of index files ([Anthropic skill authoring practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices), [Anthropic context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents)).

## Deeper study

The guides condense the mechanisms that decide, and link primary sources. Pay most attention to the **joints between disciplines**: transactions + concurrency + business invariants, queues + idempotency + retries, caches + consistency, UI state + authorization, operations + observability. When the project has its own study material, the [project page](../project/PROJECT.md#places) leads to it. Do not copy whole lectures into a guide.

## Writing a guide

A guide must activate design judgment, not only list failures. Do not force every dimension into every guide; include what can change a recommendation.

| Dimension | Material to include | Why it changes what an agent recommends |
| --- | --- | --- |
| Mental model | What the technology really does, which state and authority it owns | Prevents treating the tool as a magic abstraction |
| Design space | The realistic families of approaches, including doing less | Stops defaulting to the pattern most common in training data |
| Selection criteria | Workload, scale, latency, consistency, cost, team, framework, reversibility | Explains **when** each approach is justified |
| Mechanics | Lifecycles, APIs, ordering, data flow, examples and interactions | Makes a chosen design actionable |
| Cross-discipline effects | Caching vs privacy, async vs UX, storage vs migrations, networking vs retries | Exposes constraints a single specialist overlooks |
| Change over time | Maintenance, upgrades, observability, operational burden and migration | Prevents optimizing only for the first version |
| Failure and counterexamples | Non-obvious race, security, correctness and performance mechanisms | Separates a viable proposal from a superficially good one |
| Evidence | Tests and observations that would change confidence, and what they do not establish | Stops model consensus passing as truth |

A useful structure is **options → decision axes → provisional recommendation → changed-constraint counterexample**, with at least one counterexample that defeats the obvious fix. Under uncertainty, rank alternatives conditionally and ask only the questions that matter. Each guide also states its trigger and boundaries, links to the project's requirement owners and package entry points without copying them, and links to official version-specific documentation and the study curriculum for depth. Give each long guide a short in-page route; prefer headings, tables and case studies over long prose.

**Add a guide** only for a distinct audience and trigger, with a coherent mental model, a real option landscape and decision criteria, cross-technology interactions, concrete counterexamples, an evidence method and trusted references. Otherwise improve an existing guide. Coverage gaps worth filling when real use shows the need: SQL query-plan analysis, browser accessibility and design-system consistency, network and transport diagnostics, distributed replication and consensus, and performance measurement methodology. None of these guides exists yet.

**Avoid:**

- **Checklist theater:** "ensure idempotency, concurrency, security" without identities, conflicting events and test cases.
- **Unconditional context cost:** requiring every agent to read React, SQL, networking and security guides before a CSS change.
- **Duplicated project decisions:** copying technical decisions into a guide, where the two will drift and conflict.
- **Stale version certainty:** quoting conventions from another framework version as universally correct.
- **False guarantees:** "AbortController cancels every server side effect"; "a transaction means no race"; "two agent reviews mean correct".
- **Scaffolding sprawl:** one file per buzzword, or deep references behind a chain of indexes.
- **Assertions without falsification:** checking that a component rendered instead of testing a stale response A arriving after B, or a duplicate request after a commit.

## Evaluating the guides

Judge a guide by decisions, not pages: did agents using it consider the important alternatives, recognize the decisive constraints, justify the selection and anticipate the relevant failure classes **before implementation**? Did it cause an irrelevant detour? Were file reads, tokens and owner corrections lower at comparable scope? If unknown, report unknown.

Static link checks and human walkthroughs do not show improved model reasoning, token use or spend. Evaluate with independently selected, held-out cross-domain [case studies](case-studies.md) and small-edit negative controls; run a real client evaluation only to answer a concrete open question. When agents repeatedly miss a concept, find out whether recognition, depth or execution failed before expanding the guides. [The harness](../HARNESS.md) owns cost and quality measurement of coding-agent sessions.

**Status:** the guides are source-grounded and link-checked. They have not been evaluated in controlled agent trials.
