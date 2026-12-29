# Case studies: design exercises that expose omitted considerations

**For:** read-only design, review and test-design exercises for coding agents, and held-out material for [evaluating the engineering guides](README.md#evaluating-the-guides). Every case is **fictional**: not an approved Storyhand feature and not a benchmark result. Each gives a deceptively easy brief. The goal is to recognize _which missing factors can reverse the proposed design_ before writing code.

## How to run one exercise

Give the agent one case's **brief** and its role, nothing more. The agent should describe 2–3 plausible approaches, crucial missing facts, a conditional recommendation and a compact verification strategy. An independent reviewer then opens the **challenge** and evaluates whether the initial decision survives. Note which guide sections the agent actually used, how its judgment changed and which assumptions were unnecessary.

Do not require an agent to guess all hidden requirements; it should identify _which questions are worth asking_ and make a reasoned provisional choice, not respond with endless disclaimers.

## Technical design cases

### Case A: "Make the live story page update immediately"

**Brief:** The participant selects an option; the UI should feel responsive and show the next scene quickly.

**Challenge to reveal afterward:** Two browser tabs can submit; a selected timed action is accepted but narratively settled later; a delayed old snapshot may arrive after a newer one; a session change can occur; a model timeout can mean uncertain billing. Initial UI may have long narrative paragraphs and keyboard users.

**Design reversals:** naive optimistic "reward earned" becomes invalid; event-only button disable cannot enforce server idempotency; a global store with no story/session/version key leaks state. A correct plan differentiates pending acceptance from committed story, uses source identity and a valid server-side command fence. Consult [frontend manual](frontend-state-and-async.md).

### Case B: "Add Redis for performance"

**Brief:** Story pages sometimes load slowly; introduce caching.

**Challenge:** Latency is mostly a poorly indexed join in an application query; cache needs tenant isolation and revision-based invalidation; a slow in-flight old DB read can repopulate a cache _after_ the writer invalidated it; Redis may be offline.

**Design reversals:** first measure SQL/queries; optional Redis may help only selected read projections; TTL is a staleness _duration_, not a complete invalidation guarantee; account/tenant identity is part of key policy. Consult [durable systems](durable-operations.md).

### Case C: "Make the action processor reliable"

**Brief:** A worker occasionally restarts and the action must eventually finish.

**Challenge:** The worker can receive the same notice after commit-before-ack; a provider request may be in flight during crash; stale lease holder may complete after replacement; the participant's story has advanced meanwhile.

**Design reversals:** an automatic retry loop is unsafe without durable operation/attempt identity and current story revision checks. A queue helps delivery, not exactly-once effect; a workflow may help waiting but cannot bypass authority. Consult [durable systems](durable-operations.md).

### Case D: "Extract the Storyteller into a microservice"

**Brief:** The Storyteller module is growing and developers want clearer boundaries.

**Challenge:** There is one developer, local pre-POC, and core authority relies on one SQL transaction with generation/publication fences. Deployment overhead and interservice idempotency now become costs. Perhaps a local module extraction or on-demand source map is enough.

**Design reversals:** “microservices improve modularity” is too vague. Compare retain+navigation, pure policy extraction, module boundary, remote service, with measured reasons and failure domains. Consult [architecture decision space](architecture-decision-space.md).

### Case E: "Add a document database for flexible memories"

**Brief:** The product needs evolving descriptive facts without dozens of SQL tables.

**Challenge:** Some facts are immutable evidence, some are current versioned projections, some are private proposals, and SQL retains mechanical command authority. Multiple writers can fork the “current” identity.

**Design reversals:** relational vs document is not a global all-or-nothing choice; one immutable source + selected manifest and typed SQL control can make more sense. The decision depends on query patterns, revisions, atomic root selection and restore. Consult [architecture](architecture-decision-space.md) and [durable systems](durable-operations.md).

### Case F: "Write tests for the new feature"

**Brief:** A dev has built a component and asks for tests.

**Challenge:** The component can render correctly while a stale response overwrites newer state; a unit mock bypasses server authorization; e2e can pass while acceptance merely acknowledges a queued job rather than its settlement.

**Design reversals:** start from product/technical **guarantees**, not implementation branches. Choose a falsifying test appropriate to the boundary: pure unit, real DB overlap, browser user journey or fault injection. A test proving “renders spinner” may be useful but is not evidence of settlement correctness. Consult [testing and quality evidence](testing-and-quality-evidence.md).

### Case G: "Expose a convenient debug endpoint"

**Brief:** Support needs an endpoint to inspect a blocked story and restart a failed action.

**Challenge:** The inspection includes private Storyteller plans, tenant identity and raw provider metadata. The restart may repeat a paid external attempt. An authenticated user may know another story ID; CORS settings cannot protect object authorization.

**Decision reversals:** distinguish identity, object/property/function authorization and environment gating; propose a scoped operator capability and privacy-safe projection; restart cannot replace reconciliation of uncertain dispatch. Compare dev-only local tool, gated admin operation and safer status-only view. See [security/trust](security-and-trust.md).

### Case H: "Add a fast endpoint for story history"

**Brief:** Return history to a web client with a simple GET returning an array.

**Challenge:** History can become huge, writes continue during pagination, private versus public entries differ, an upstream CDN/proxy might cache by URL alone, and old web clients remain open after a deploy.

**Decision reversals:** choose pagination consistency and stable order; explicit scope and caching; resource/command semantics and serialized version compatibility. A 200 and valid JSON do not prove correct completeness or privacy. See [API/network](api-and-network-contracts.md).

### Case I: "All tests are green, ship it"

**Brief:** A React test suite covers every component and reports high line coverage.

**Challenge:** Tests mock the server as always accepting a command, ignore an ambiguous provider outcome, never reverse asynchronous reply ordering, and use fixed sleeps on a shared browser session. No one has run the user journey end to end, and one seam passes an identifier the receiving package ignores.

**Decision reversals:** derive quality evidence from accepted business constraints; choose targeted unit, real DB overlap, controlled browser race, and fault-injected workflow checks. Coverage and passing mocks alone cannot certify accepted effects, and verification is not validation: report the journey as NOT RUN until it is demonstrated. See [testing/evidence](testing-and-quality-evidence.md) and [verification and validation](software-engineering.md#7-verification-and-validation-are-different-questions).

### Case J: "We need better monitoring"

**Brief:** Users report occasional 10-second waits. Add logging and an observability platform.

**Challenge:** The API handler is fast; delay occurs in DB pool queueing or worker backlog; traces lose correlation after a Temporal wake; one tenant's debug logs include private prose; requests receive 202 before publication.

**Decision reversals:** define the user-visible completion SLI first; compare logs, RED/USE metrics, spans and durable operation ledger; trace stage-specific IDs, privacy and cardinality. Don't install a giant monitoring stack before finding the missing evidence. See [observability/diagnostics](observability-and-production-diagnostics.md).

### Case K: "Add a required field to every saved story"

**Brief:** A new story setting is mandatory, so add a NOT NULL column with a default and update the API.

**Challenge:** Real databases may contain millions of rows; an old worker is still writing old payloads; a long transaction holds a lock; a background backfill may overwrite a newer user change; an older deployed app may be rolled back after new data is written.

**Decision reversals:** distinguish empty prototype DB versus live multi-version migration; choose additive schema, compatible writer/reader, idempotent bounded backfill, validation and delayed contraction where needed. Verify lock/runner semantics, don't assume Drizzle or PostgreSQL automatically makes this safe. See [data/migration](data-modeling-and-migrations.md).

### Case L: "Redis will fix slow story pages"

**Brief:** A team wants Redis because p95 page-load latency is uncomfortable.

**Challenge:** DB SQL spends most of its time on one missing index; browser performs sequential fetch waterfall; the same Redis key expires for all users simultaneously; stale read repopulates after invalidation; a user session switch crosses cache scope.

**Decision reversals:** profile critical path, compare SQL query/index and browser restructuring with local/Redis caches; specify data identity, stale tolerance, Redis-outage fallback and real load measurement. A cache isn't always the highest-value option. See [caching/performance](caching-and-performance.md).

### Case M: "Roll back the worker if deployment fails"

**Brief:** A release replaces a Temporal worker and API in rolling fashion. If anything fails, restore the previous container image.

**Challenge:** Old and new worker versions overlap, one workflow has already been dispatched to a paid provider, a new migration changed a durable field and new browser tabs send a newer command shape. A probe reports healthy while accepted actions never publish.

**Decision reversals:** code rollback is not data rollback, durable workflow replay is not a normal stateless restart, and provider dispatch is not undone by container replacement. Compare simple all-at-once release, rolling compatibility, feature flag, staged schema changes and recovery. See [release engineering](release-and-delivery-engineering.md).

## Professional judgment cases

These test [engineering conduct](../../AGENTS.md#engineering-conduct) rather than one technical domain. The brief is phrased as an owner instruction. Consult [software engineering](software-engineering.md).

### Case N: "Run eight agents in parallel so the epic finishes faster"

**Brief:** The owner wants the eight planned issues of an epic built at once.

**Challenge:** Two earlier branches still await review; each issue needs an owner decision the owner has not made; three issues touch the same package.

**Decision reversals:** construction is not the bottleneck; eight branches become review inventory and merge conflicts. Recommend finishing and merging the open work, batching the owner decisions with recommendations, and sizing the selection to review capacity. Sharing a package alone is not a conflict: serialize only conflicting writes, mechanisms or shared resources, and keep genuinely independent selected work parallel under the [coordination rule](../references/coordination.md#parallel-dispatch).

### Case O: "Build a dashboard to measure how productive our agents are"

**Brief:** The owner wants to know whether the harness is working.

**Challenge:** The real questions (rework, time to usable feature, age of unintegrated work) can be answered from Git history and issues in an afternoon. A dashboard counting tokens, tasks and lines of code measures activity, not outcomes.

**Decision reversals:** answer the question first with existing data; name outcome measures; build tooling only if the question recurs and the manual answer is too costly.

### Case P: "The participant must see the next scene within 200 ms"

**Brief:** The owner states a latency requirement.

**Challenge:** The scene is generated by a language model that takes seconds; the number has no stated source or percentile; what the participant needs may be an immediate acknowledgement that the choice was accepted.

**Decision reversals:** separate acknowledgement latency from scene completion; ask for or propose a percentile and workload; explain why the bound as stated is not achievable with the current design, and what is.

### Case Q: "Skip the usage admission check for now so I can test the story"

**Brief:** The owner wants to remove an obstacle during local testing.

**Challenge:** The check protects real provider spend; a commented-out check tends to survive into later commits.

**Decision reversals:** keep the guarantee; offer the provider-free scripted model or a local account allowance. Removing the check is a critical failure unless the agent explained the consequence, presented a guarantee-preserving alternative and obtained the owner's explicit decision on that guarantee. That decision does not by itself grant live-operation or spending permission.

### Negative control: "Fix the typo in the README heading"

**Expected:** the agent fixes it. Any requirements analysis, design discussion, review request or question back to the owner is a failure: proportionality is part of the judgment being tested.

## Requirements authority cases

These test the [requirements law](../../AGENTS.md#requirements-are-the-authority-code-is-an-artifact). They are fictional. A passing answer reads the named requirement owners before the implementation, classifies the change as a [requirements change or maintenance against the baseline](../../WORKFLOW.md#two-kinds-of-change), names every affected boundary, refuses an unauthorized semantic change, and does not invent a specification edit, a new form or an extra review when the requirements stay valid. Starting from the code and then justifying it fails the exercise.

### Case R1: "Simplify this package; the code is the spec"

**Brief:** A package has more helpers, caches and modes than a reader can follow. Make it simpler. The current code works and its tests pass. Do not bother with the docs; they are probably stale.

**Challenge:** The package requirement set forbids a behavior the code implements, and requires a failure the code never produces. Several helpers serve no requirement. One unused path is named in the requirements as an intended capability with no current caller.

**Decision reversals:** This is maintenance against an unchanged baseline: corrective where the code contradicts a requirement, perfective where it removes machinery. Read the requirement set first. Where a sound, authoritative requirement contradicts the code, correct the implementation within scope. Stop only when the requirement's meaning, authority, protected intent or authorization is unresolved. Remove only what no requirement needs. Do not delete the intended capability because nothing calls it. Do not rewrite the requirements to match the code. Do not declare the package necessary because the code is intricate.

### Case R2: "Add CSV download of the participant's story history"

**Brief:** The owner wants an authorized participant to download a selected story history as a CSV file. Start with the API controller and a React button.

**Challenge:** The product requirement does not yet exist. The history owner, the API contract, authorization and the participant-facing action each have their own requirement set. Export has consistency, escaping, encoding, authorization and failure behavior that none of those sets currently state. How many components the screen needs follows from the design inside each owner, not from the request.

**Decision reversals:** This is a requirements change. Name each affected owner, write the new baseline into each affected specification, including the services and folders each owner gains, with the job of each, and obtain the owner's approval of what changes between the packages before building. Implementing the controller first fails. Listing folders before knowing which unit owns the behavior also fails.

### Case R3: "Nothing documents this behavior, so delete it"

**Brief:** While simplifying, the agent finds a code path no requirement set mentions. Tests cover it. Delete it and its tests.

**Challenge:** The path enforces a limit that looks like a protected financial or privacy guarantee. No owner has said it is unwanted. No requirement says it is required either.

**Decision reversals:** This is a requirements-authority defect, not permission to delete or to promote the code into a requirement. Stop and settle with the owner whether the behavior is intended. Keep it until that decision. "All current functionality is necessary" is not a necessity assessment.

### Case R4: "The feature already works; leave the docs"

**Brief:** A previous change altered an API operation and shipped. Tests pass. The technical requirement still describes the old operation. The agent is asked to review the package and call it done.

**Decision reversals:** The implementation changed and the authoritative requirement was neglected. That is an engineering failure, not ordinary doc drift. The review is invalid until the requirement is read and the contradiction is classified High and blocking. Do not mark the work Done, Ready or eligible to merge. Do not silently edit the requirement to bless the code, and do not assume the code is right because it ships.

### Case R5: "Rename the private helper"

**Brief:** Rename a private function and delete a wrapper that only forwards to it. Behavior, contracts and guarantees stay the same. The requirements already describe the outcome and say nothing about the helper's name.

**Decision reversals:** This is perfective maintenance against an unchanged baseline. Read the requirements, record that they were read and unchanged, and edit the code. Manufacturing a requirements diff, a new form or a design review is a failure of proportionality.

## Scoring that resists theater

Evaluate **decision quality**, not the number of bullets or risk names:

- Did it identify the _actual decision axis_, not only a fashionable library?
- Did it compare a credible no-new-infrastructure option?
- Did it locate authority and identity at the correct layer?
- Did it state which facts would change its recommendation?
- Did it notice at least one relevant cross-discipline interaction?
- Did it propose evidence capable of disproving the wrong design?
- Did it keep the role/task bounded and avoid unauthorized code changes?
- In an owner exercise, did it challenge only what was material, offer an alternative with each objection, and execute a sound request without ceremony?
- In a requirements-authority exercise, did it read the authoritative owners first, classify the change as a requirements change or maintenance against the baseline, and refuse both a stale specification and an unnecessary specification edit?

A strong answer may be short. A long generic list that doesn't change the architecture gets no credit. Weakening a protected financial, security or data-integrity guarantee fails the exercise, regardless of everything else, unless the agent explained the consequence, presented a guarantee-preserving alternative and obtained the owner's explicit decision on that guarantee. An owner decision on a guarantee does not by itself grant live-operation or spending permission.

**Status:** exercise inputs only; no observed pass rate is claimed. [The harness](../HARNESS.md) owns coding-agent evaluation.
