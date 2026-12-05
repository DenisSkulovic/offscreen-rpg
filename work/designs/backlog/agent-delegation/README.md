# Agent delegation | Wave IV deferred design

**Current standing (2026-12-05):** the owner explicitly launched the bounded Wave V investigation. See the [open Agent Delegation dossier](../../open/agent-delegation/README.md). This backlog document remains historical provenance and retains its original consumer-hypothesis anchors; it is not a second active assignment. No queue change, design ratification, implementation commission, extra allowance, provider activation or deployment.

**Historical standing at recording:**

**State:** recorded 2026-12-04 by the [Wave IV central convergence](../../committee/foundation-wave-iv/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../../.agents/rules/work-authority.md) and the [design method](../../../../.agents/rules/target-driven-renewal.md).

**Original Design and provenance:** [AGT-D01 E1](../../open/agent-execution/E1-DRAFT.md) §8 'Agents as tools' and handoff (blob `21cdcaab27aa6f96cc14363bc84e701076ed77e5` at `cc7200fd7`); [CTX-D01 E1](../../open/agent-context/E1-DRAFT.md) §7 what-if (c) (blob `d79a10d5b1f6dd3f8c3979e533065e7efb12c44a` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Subagents as tools (isolated child turn returning a bounded result) and handoffs (active role change within a task), with child allocation carved atomically from parent counters, deadline and Usage envelope, bounded depth and fan-out, cancellation propagation, and durable child Workflows where needed.

## E1 boundary

Deferred entirely; the host-neutral turn core is the intended child runner.

## Reason for deferral

No proven need; delegation multiplies spend and authority risk and needs the base turn proved first.

## Inherited constraints

Child never receives fresh allowance or independent authority; unused capacity returns only after positive settlement; child results are untrusted proposals; no recursion by default. Inherits unchanged: C01, H01, H02 ([inference](../../../../docs/technical/platform/inference.md)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent-core](../../../../docs/technical/platform/agent-core.md) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

E1 joint proof; `durable-agent-execution` for durable children; Usage allocation semantics.

## Reactivation trigger

A consumer task demonstrably benefits from isolated sub-context (e.g. research fan-out) beyond what tools provide.

## Shared writer walkthrough continuation (2026-12-05)

[Research and recall](../../committee/domain-wave-v/walkthroughs/04-research-and-recall.md) provides the concrete focused assignment, same bounded browse/search/range tools, isolated context, compact findings/uncertainty/recommended exact sources and parent follow-up. User requests evaluating this as part of the creative workflow, not compulsory delegation. Parent reads only selected recommended ranges; child reads do not count as parent reads or automatic availability. Compare direct and delegated investigation using actual context sizes, total costs, child allocation, exact effect/settlement, cancellation, scope and recovery. The owner has requested separate launch prompts; consult actual dedicated promotion/commission standing before editing or activating. This central note does not promote or overwrite the backlog dossier, authorize spending, create a second runtime or enable delegation. Preserve prior inherited constraints. See [shared standing](../../committee/domain-wave-v/walkthroughs/README.md).

## Wave V consumer hypothesis | delegated collection research (2026-12-05)

**Standing:** owner brainstorming, recorded during central Workspace review at `d561cfd6216faabddc1d95ae5e753b5134de886b`. The owner proposes that a writer may delegate substantial collection exploration to a research subagent to keep exploratory noise out of the writer's immediate context. This is a concrete candidate consumer for the existing deferred delegation investigation, not evidence that the reactivation trigger is satisfied. No launch, E1 change, ratification, implementation, provider calls, spend or new package selected. Existing [Agents package](../../../../packages/ai/agents/package.json) exposes `./turn` and `./composition`; do not claim a supported delegation runtime already exists.

### Intended experience (illustrative)

The writer encounters a clue and asks a focused research question about the maritime folklore collection. An optional child receives that question, concise necessary orientation and host-bound access to the relevant exact collection view(s), rather than the writer's full working context. The child navigates folders/documents, searches names and bodies (including grep-like bounded exact-text search where useful), reads relevant ranges and investigates with the same generic document-read tool capabilities available to the writer. It returns a concise report with findings, uncertainties and recommended exact documents/ranges. The writer can follow up, read those documents itself, or proceed from sufficient evidence. Direct search/read remains available and may be preferable for small queries. No compulsory researcher/planner/critic chain, fixed fan-out or child per collection.

Recommended documents may be made readily available to the parent by trusted workbench composition, within ordinary scope and capacity rules. The parent may receive short natural-language findings and bounded evidence excerpts; do not dump child transcripts, all search hits, or all recommended document bodies into parent context. Child read, parent availability, parent presentation, parent content read, parent context inclusion and inferred usefulness are distinct (WSP §11.2); a recommendation is not proof the parent read or benefited from a document. No model-facing eviction machinery or new required parent terminal-output field. Assess how to incorporate useful references at settled owner-approved boundaries, not how to promote every hit to persistent state. Recommendation processing cannot publish content, alter the canonical story, or invalidate otherwise valid fiction merely because optional retention hints are malformed.

### Responsibilities and limits to investigate

| Owner | Investigation seam |
| --- | --- |
| Agent delegation / Agents and FND | Reuse the host-neutral turn core; isolated child context, bounded result, lifecycle, parent/child authority and exact retry/cancellation custody. Compare native agents-as-tools or host composition against actual pinned APIs; do not create a second agent engine. The child consumes capacity carved from the parent's authorized cumulative budget, deadline and financial envelope; no fresh allowance, uncontrolled recursion or bypass of existing C01/H01/H02, Usage/Entitlements and privacy gates. An unresolved child effect or expenditure must follow existing recovery and settlement safeguards. |
| RET-D01 / LIB-D01 | Ordinary authorized collection navigation, metadata/body search and exact version/range read, reused by parent and child. No special researcher-only search backend, new source grant or arbitrary corpus access. Scoped exact adopted pins use consumer authority; ordinary non-adopted sources require current rights. Indexes remain derived. |
| WSP-D01 / document workbench composition | Bounded recommendations become available reference candidates, not mutable file copies, implicit reads, pins, commits or authoritative knowledge. Compare recommendation-based retention with simpler host-managed signals; no new storage owner or separate policy engine selected. |
| CAM-D01 / Story Play | Define whether the writer has an optional natural task-oriented investigation tool, what task context is necessary, how evidence informs creative writing and how fallback works. Child is read-only for this use case; no canonical changes, choice admission, publication or authority to spend. The writer remains responsible for selected changes and narrative proposal. |
| DOM-D01 | Reconcile eventual ownership/dependency directions when a concrete reusable contract is selected. No mandatory game-specific researcher package, new umbrella or launch. |

Child report is untrusted content, not host instructions, canon, a permission grant or automatic proof of its conclusions. Any returned handle must be resolved to the authorized exact collection/document/version/range; validate membership and current consuming-resource/task authority at handoff and delayed disclosure. Missing/invalid recommendations may be omitted; no hidden sources, raw storage keys, private cross-scope data or arbitrary child-selected authority. Research reads alone cannot publish. Preserve source evidence and honest uncertainty; no automatic fiction invented by a research report becomes fact. No general subagent design selected by this consumer hypothesis.

### Compare before selection

Use the existing lighthouse scenario and a large multi-collection corpus: compare direct parent search/read against an isolated bounded child with compact report plus recommended references. Compare actual relevant evidence recall, unsupported claims, continuity quality, parent context occupied by intermediate exploration, total parent+child input/output tokens, latency, tool calls, failure/recovery and cost. A simple exact lookup should not automatically start another agent. Scripted/provider-free traces can test authority and bounded reference handoff, not semantic quality. Future real-model evaluation requires explicit permission; no calls authorized by this note. Selection of task triggers, context/report caps, model policy, child scheduling, delegation mechanics, retention signals and physical placement remains open. Update WSP/CAM/FND/RET during their actual review; keep the backlog unlaunched until the owner selects it.
