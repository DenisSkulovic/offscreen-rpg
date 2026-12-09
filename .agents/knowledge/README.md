# Engineering knowledge for coding-agent roles

**Owner:** layer-zero coding-agent harness. **Audience:** architects, implementers, reviewers, test strategists and coordinators developing Offscreen RPG. **Not:** the in-game Storyteller. This is an **engineering memory library**, not a replacement for the game's product and technical contracts.

**Purpose:** a capable coding model can explain an engineering trade-off *when challenged* but still deliver its first convenient answer without considering that trade-off. This library is an external **professional memory and design-space activator**: mental models, legitimate approaches, when/why to choose them, interacting constraints, implementation techniques, evolution costs, failure mechanisms and proof. It should activate deeper engineering judgment *before* the initial recommendation, not merely help debug a bad implementation later.

## Recognition before depth

For consequential design/review, or a material unresolved planning/qualification concern, identify the actual decision and cross-boundary interactions before the first recommendation. The questions are advisory cues, not selected project facts or a required checklist. Pick the relevant section(s), not every link in a row. One or two manuals are an economical starting point, not a ceiling or a minimum. A settled tiny edit needs none. A worker receives chosen invariants and proof, not rediscovery of architecture.

| Decision signal | Recognition questions | First depth / adjacent depth |
| --- | --- | --- |
| A request names a mechanism before an outcome, or is vague about what done means | Which need and requirement does it serve? What would count as done, and what evidence would show it? Is it an example, a preference or a requirement? | [Levels from need to proof](software-engineering.md#2-from-need-to-proof-keep-the-levels-apart), [professional conduct](software-engineering.md#10-professional-conduct-advise-the-owner-do-not-just-obey) |
| Behavior that crosses packages, or a claim that a feature is done | Which user journey does it serve? Who owns each step and each seam? Was the journey demonstrated, or only its parts tested? | [Systems thinking](software-engineering.md#3-systems-thinking-the-outcome-is-owned-end-to-end), [verification and validation](software-engineering.md#7-verification-and-validation-are-different-questions) |
| Planning a batch of Changes, parallel agents, or a new process, review or harness step | Where is the bottleneck: construction, review, integration or owner decisions? Could an open item be finished instead? What defect would the new step catch? | [Delivery flow](software-engineering.md#9-delivery-flow-optimize-finished-outcomes), [procedural complexity](software-engineering.md#4-complexity-is-the-cost-that-compounds) |
| New module, service, abstraction, replacement or extraction | What quality attribute is changing? Who owns state/decision? What change or deployment coupling moves? Can a smaller boundary suffice? | [Architecture patterns](architecture-decision-space.md#2-architectural-patterns-solve-different-problems), [coupling](architecture-decision-space.md#3-ownership-cohesion-and-change-coupling), [evolution](architecture-decision-space.md#5-reversibility-evolution-and-delivery-economics) |
| Concurrent writers, shared allowance, durable state | Which record/predicate is authoritative? What can change between read and write? Are absent rows, stale workers or external effects involved? | [Concurrency control](durable-operations.md#2-choose-concurrency-control-from-the-invariant), [identity and time](data-modeling-and-migrations.md#3-model-invariants-relationships-and-time) |
| Queue, workflow, timeout, external effect | Which intent, attempt and receipt survive restart? What if remote outcome is unknown? Can duplicates, stale completion or costs violate the invariant? | [Async patterns](durable-operations.md#4-synchronous-async-and-workflow-patterns), [external protocols](durable-operations.md#5-third-party-protocols-are-products-to-maintain), [resource governance](security-and-trust.md#6-abuse-control-and-resource-governance) |
| Data shape, history, migration or persistence choice | What is truth vs projection? What query and retention patterns matter? Can old/new readers and writers coexist? | [Representation](data-modeling-and-migrations.md#2-choose-how-facts-are-represented-and-owned), [online evolution](data-modeling-and-migrations.md#5-online-schema-evolution-is-a-multi-version-protocol), [release compatibility](release-and-delivery-engineering.md#4-progressive-rollout-and-mixed-version-compatibility) |
| Public API, streaming, integration, transport | What does the response promise? What about reconnect, ordering, proxy buffering, retry amplification, deadlines, backpressure and authority? | [Method/status/retry](api-and-network-contracts.md#3-method-status-identity-and-retry-semantics), [proxy](api-and-network-contracts.md#5-networks-proxies-and-caches-are-part-of-the-system), [delivery shapes](api-and-network-contracts.md#6-communication-and-delivery-shapes) |
| Privacy, account, privilege, tool use, external content | Who may act on which object? What inputs are hostile? Which data leaves trust boundary? How is resource use bounded? | [Trust boundary](security-and-trust.md#1-model-assets-actors-and-trust-boundaries), [tenant isolation](security-and-trust.md#2-authentication-authorization-and-tenant-isolation), [content trust](security-and-trust.md#4-data-code-and-external-content-have-different-trust-levels) |
| Latency, throughput, caching, resource pressure | Is the bottleneck measured? What workload/peak matters? What freshness/identity promise changes? What happens during restart, saturation or invalidation? | [Bottleneck](caching-and-performance.md#2-identify-the-bottleneck-before-changing-the-architecture), [freshness](caching-and-performance.md#4-freshness-invalidation-and-race-design), [capacity](observability-and-production-diagnostics.md#4-understand-latency-capacity-and-queueing) |
| UI state, forms, user commands, async display | Who owns each state and lifecycle? What does pending mean? Can old responses, retries or rollback misrepresent committed truth? | [State ownership](frontend-state-and-async.md#1-state-inventory-before-library-choice), [races](frontend-state-and-async.md#3-races-can-break-update-authority-and-display-consistency), [optimism](frontend-state-and-async.md#5-mutations-and-optimism-are-temporary-claims) |
| Player experience, information hierarchy, visual direction | What is the next meaningful action? What tone and layout alternatives exist? What are keyboard, focus, motion and responsive consequences? | [Visual thesis](interface-design-craft.md#1-form-a-visual-thesis), [pattern choice](interface-design-craft.md#2-select-the-right-interface-pattern), [accessibility](interface-design-craft.md#5-behavior-feedback-and-accessibility) |
| Incident, monitoring, ambiguous progress or readiness | What observation distinguishes rival explanations? What identity joins attempts across boundaries? Which metrics are missing or misleading? | [Signals](observability-and-production-diagnostics.md#2-choose-logs-metrics-traces-and-profiles-for-different-jobs), [correlation](observability-and-production-diagnostics.md#3-track-one-business-operation-across-boundaries), [telemetry limits](observability-and-production-diagnostics.md#5-design-telemetry-with-semantic-meaning-and-limits) |
| Artifact build, deployment, rollout, rollback | Which immutable artifact/config is running? What remains after rollback? Which mixed versions, effects and migrations constrain recovery? | [Provenance](release-and-delivery-engineering.md#3-build-provenance-identity-and-environment), [rollback](release-and-delivery-engineering.md#6-rollback-is-a-business-and-data-protocol) |
| New guarantee, experiment, evaluation or disputed claim | Which evidence could falsify it? Does the test model the actual boundary? What samples, negative cases and alternative explanations matter? | [Claim boundary](testing-and-quality-evidence.md#1-the-test-must-match-the-claim), [fault sequences](testing-and-quality-evidence.md#5-concurrency-fault-injection-and-sequence-coverage), [nondeterminism](testing-and-quality-evidence.md#7-coverage-statistics-and-nondeterministic-components) |

## Domain index for additional depth

| When the role is deciding or reviewing… | Load this pack | What it brings that a generic checklist misses |
| --- | --- | --- |
| Any consequential engineering judgment: requirements, system behavior, trade-offs, evidence, delivery flow, conduct with the owner | [Software engineering](software-engineering.md) | The discipline that governs the specialist packs: levels from need to proof, systems thinking, lifetime economics, verification versus validation, flow and professional judgment |
| Cross-component architecture, modularity, service boundaries, patterns, technology selection | [Architecture decision space](architecture-decision-space.md) | Layers vs slices vs ports/adapters vs DDD vs modules/microservices; why each exists, selection criteria, reversibility and change cost |
| Visual/interaction design, interface personality, typography, hierarchy and UI critique | [Interface design craft](interface-design-craft.md) | Visual direction, competing layouts, user attention, responsive composition, design-system trade-offs and actual rendered review |
| React and Next.js state, data fetching, transitions, stale replies, cache identities, forms | [Frontend state and asynchronous UI](frontend-state-and-async.md) | State ownership, local/URL/server/query-cache options, effect lifetimes, competing update strategies, races and proof |
| PostgreSQL/Drizzle operations, jobs, Temporal, outbox, transactions, external effects, retry, multi-tenant boundaries | [Durable operations and concurrent state](durable-operations.md) | Data storage/query choices, transactions/locks, caches, sync vs async, workflows, external integrations, operations and evidence |
| API contracts, HTTP, network/proxy semantics, pagination, streaming and compatibility | [API and network contracts](api-and-network-contracts.md) | REST/RPC/GraphQL choices, status/retry meaning, versioning, caching, transport and client/server evolution |
| Authentication, tenant permissions, privacy, public tools or expensive/unsafe operations | [Security and trust boundaries](security-and-trust.md) | Threat boundaries, authn/authz choices, browser protections, secrets, least privilege, abuse/resource governance |
| Designing meaningful tests, E2E journeys, quality gates or AI evaluation | [Testing and quality evidence](testing-and-quality-evidence.md) | Test boundary selection, doubles, deterministic ordering, property-based/fault tests, flaky E2E, quality claims |
| Instrumentation, latency, incidents, trace design, SLOs or recovery | [Observability and production diagnosis](observability-and-production-diagnostics.md) | Logs/metrics/traces/profiles, correlation, resource costs, sampling and alert/rollback choices |
| Data entities, SQL/JSON/immutable sources, constraints, query design and migration | [Data modeling and online migrations](data-modeling-and-migrations.md) | Identity, normalization, history, query access, online DDL, backfills and compatibility choices |
| Slow/costly reads, Redis/CDN, frontend performance, throughput or invalidation | [Caching and performance](caching-and-performance.md) | Bottleneck diagnosis, cache options, consistency, stampede, resource and evolution economics |
| Build/deploy, hosted releases, rolling versions, configuration, rollback | [Release and delivery engineering](release-and-delivery-engineering.md) | Artifact identity, delivery alternatives, app/schema/worker compatibility, exposure and operational recovery |
| A role needs to decide *what evidence proves a design* | [Knowledge pack standard and role proof obligations](pack-standard.md) | How expert knowledge enters design, reviews and test planning, and how to avoid false confidence |
| Designing or judging a knowledge-assisted workflow | [Counterexample laboratory](scenario-lab.md) | Deliberately deceptive mini-specs plus hidden failure mechanisms that a plausible first-pass design can miss |

The packs are **portable expertise**, not system requirements. Product behavior belongs in `docs/`; technical architecture decisions belong in `docs/technical/`; code/tests expose implementation. If a pack recommends a different pattern from an accepted contract, compare alternatives and flag the conflict. It never silently rewrites the spec.

## Role activation: knowledge before the first confident plan

For a **consequential task**, the coordinator assigns a role, then the role should:

1. Name the decision, product/technical authority, **the plausible solution families and constraints that might change the answer**. Failure risk is one dimension, not the organizing principle.
2. Select one relevant section first; expand to another domain or more sections when a material interaction warrants it. Do not load unrelated manuals.
3. Use its **design-space map, trade-off/selection model, interactions and failure examples** to build or challenge the proposal. Do not just copy a checklist into the final answer.
4. Produce a brief **knowledge receipt**: `consulted [pack/section] → options actually compared → decisive constraints and interactions → preferred choice and why → what could reverse it → minimum useful evidence`. Include risks where relevant, not as the only output.
5. Before handing work to the selected implementation client, carry the **identified invariants and negative acceptance** in the bounded packet. The worker need not reload the manual when those decisions are settled; independent reviewers consult relevant expertise independently.

For a trivial local edit, a knowledge pack may be unnecessary. For a race, database migration, cross-tenant cache, retry or provider-side effect, omitting relevant domain knowledge is a design risk.

## How this differs from rules, skills, roles and specs

| Artifact | Main job | Activation |
| --- | --- | --- |
| `AGENTS.md` | Minimal universal boundaries | Always |
| [Role catalog](../roles/catalog.md) | Who owns a decision and deliverable | When orchestration matters |
| `.agents/skills/*/SKILL.md` | What procedure to follow | Task-triggered |
| **This library** | Mechanistic expertise, known traps, counterexamples and alternatives | Only the relevant role/domain |
| `docs/` and `docs/technical/` | Binding *intent and architecture* for this product | Relevant owner before consequential change |
| Tests, runtime evidence | What was actually verified | Narrow proof after or during work |

A skill may point to a large manual; that manual stays outside startup context until the question needs it. **Source references are at most one hop from the skill**, avoiding chains of five intermediary files. See [Anthropic's skill authoring practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices), [their context-engineering analysis](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents), and [the independent standard](pack-standard.md).

## The studying-repo reference

The owner's separate [Modern Software Engineer](https://github.com/DenisSkulovic/the-modern-software-engineer) repository contains a much deeper curriculum and examination library. Especially useful is its [Engineering Decision Map](https://github.com/DenisSkulovic/the-modern-software-engineer/blob/main/book/engineering-decision-map.md), which emphasizes the **joints between disciplines**, such as transactions + concurrency + business invariants, queues + idempotency + retries, caches + consistency, UI state + authorization, and operations + observability.

**Do not copy dozens of 70-KB lectures into Offscreen RPG.** The domain manuals below condense the *decision-critical mechanisms* into original working references, then link to exact chapters for deep reading when needed. This reduces duplicate authority and keeps a fresh agent from ingesting a curriculum to make one design decision.

## Growth rule

A new pack must have a unique audience/trigger, a coherent mental model, **a real design-option landscape and decision criteria**, relevant cross-technology interactions, concrete counterexamples, a proof method, and trusted deep references. If those are already covered, improve the existing pack rather than inventing a seventh "senior engineer" skill.

Prioritized candidates after measured use: dedicated SQL/query plan forensics, browser accessibility and design-system consistency, network/transport diagnostics, distributed replication/consensus, formal performance measurement, and specialized AI-system evaluation. The new data, caching and release manuals are *first editions*, not exhaustive certifications. Expand coverage from actual overlooked decisions and observed model errors. These are **coverage candidates**, not declarations that those packs already exist.

**Status:** This first edition is source-grounded and link-checked, not proven by actual Claude/Cursor role trials. The [evaluation protocol](../../.agents/references/context-economics.md) owns quality and cost measurements.
