# Designs backlog

Cleared 2026-12-03 (HOR-ROOT-01). Recover prior entries at SHA `8e337b2eeac313f990cd15f4e53374b700c7523d`.
| Candidate | State |
| --- | --- |
| [Platform-estate simplification](platform-estate-simplification/README.md) | Recorded 2026-12-03 (pass-03 X-05); not selected or designed |

## Wave IV: Agent engineering foundation

**Owner direction, 2026-12-04:** prepare the five dossiers now, but do not launch the next design wave while current Wave III designs remain in the design/review/readiness pipeline. Reactivation requires an explicit owner launch after LLM-D01, USG-D01, AUTHZ-D01, ENT-D01, DEV-D01 E2 and UI-D01 have settled their selected evolutions, all selected source Changes are independently Ready (including ordinary dependency-gated readiness) and commissioned construction has begun. Source-free AUTHZ or another explicitly agreed terminal no-source disposition satisfies its own part of the gate. Do not confuse ratification with readiness or commission. Wave III source may still be under construction at launch; assumed accepted predecessor designs are not implementation or native proof. Existing held integration/activation and independent MONO deferred obligations remain held. No automatic release, queue change, assignment, implementation or native permission. On explicit launch, refresh the actual predecessor standing and move these candidates into open through the existing lifecycle; do not treat this list as a second work selector.

| Candidate | State |
| --- | --- |
| [TOOL-D01](../open/agent-tools/README.md), [CTX-D01](../open/agent-context/README.md), [SKL-D01](../open/agent-skills/README.md), [CAP-D01](../open/agent-capabilities/README.md), [AGT-D01](../open/agent-execution/README.md) | Launched by explicit owner direction 2026-12-04; active open dossiers; [central convergence](../committee/foundation-wave-iv/portfolio-convergence.md); [portfolio review 01](../committee/foundation-wave-iv/portfolio-review-01.md); **E1 owner-ratified 2026-12-04 at `94dd32a2a` excluding E1-B** ([acceptance](../committee/foundation-wave-iv/OWNER-ACCEPTANCE.md)); construction planned in [agent-foundation](../../changes/open/agent-foundation/README.md) |

**Shared intent:** a conventional generic agent harness above Wave III's reliable generation and independent permission/spend boundaries. Evaluate maintained frameworks and open standards before bespoke mechanisms; five Designs do not imply five packages. Future domain capabilities contribute their own authorized tools, procedures and context, not a second business runtime. CAP coordinates assembly/discovery and Code Mode investigation; TOOL effect execution, CTX model-visible messages, SKL portable procedures and AGT turn lifecycle have distinct ownership. Use current canonical [Agents](../../../docs/technical/platform/agent-core.md), [Models/inference](../../../docs/technical/platform/inference.md) and [commerce](../../../docs/technical/platform/spending-and-entitlements.md) contracts and refresh predecessor seams on launch. Evolve the previously selected native SDK architecture only by explicit evidence and acceptance, not by silent override. The common proposed stopping criterion is two materially different synthetic agents (read-only research and scoped editing) assembled from the same mechanisms, with bounded, authorized provider-free execution. Then use real product requirements to drive further evolution. Historical Wave IV launch boundary: Library, Workbench, Campaign and Storyteller were then deferred. Wave V preparation is now owner-directed in the [active design catalog](../README.md#wave-v--domain-and-reusable-application-capabilities); the former combined Library/Workbench candidate is superseded for investigation by independent generic Library and Workspace. No automatic successor construction or live activation.

## Wave IV deferred agent capabilities

**Wave V coordination (2026-12-05):** [FND-D01](../open/foundation-integration/README.md) investigates the real first-consumer intersection of these deferred capabilities, especially durable execution and any necessary streaming. Keep all existing deferrals and canonical gates unless an exact bounded successor scope is explicitly selected and accepted. FND-D01 does not relaunch the twelve designs wholesale, replace their owners, or authorize source/live work.

Recorded 2026-12-04 by the [Wave IV central convergence](../committee/foundation-wave-iv/portfolio-convergence.md#7-recorded-backlog-inventory). Each is an **unlaunched** candidate with its originating Design, provenance, inherited constraints, dependencies and reactivation trigger. Not a work selector: no queue change, launch, commission or owner decision. Where part of a capability was advanced into the selected E1, the dossier keeps only the genuinely deferred successor scope. Activation and qualification gates (C01/H01/H02 and predecessors) stay in their canonical owners.

| Candidate | Originating Design | Deferred successor scope |
| --- | --- | --- |
| [Durable agent execution](durable-agent-execution/README.md) | AGT, CTX | Production Workflow host, Worker role, namespace, codec, versioning, real Usage executor fence, triggers |
| [Agent streaming](agent-streaming/README.md) | AGT, CTX (LLM owns single-step streaming) | Agent-level progressive delivery and turn events |
| [Advanced tool execution](advanced-tool-execution/README.md) | TOOL, AGT | Parallel calls, async/long-running tools, preliminary results, remote effects |
| [Agent conversations](agent-conversations/README.md) | CTX | Durable thread store and concurrency |
| [Agent memory and compaction](agent-memory-and-compaction/README.md) | CTX | Summaries, provider compaction, recall |
| [Agent skill management](agent-skill-management/README.md) | SKL | Stored, admin and user bundles; scripts |
| [Agent delegation](agent-delegation/README.md) | AGT | Agents as tools, handoffs, child allocation |
| [Agent approval and continuation](agent-approval-continuation/README.md) | AGT, TOOL | Human approval and durable waits |
| [Agent tool discovery](agent-tool-discovery/README.md) | CAP | Search and semantic discovery |
| [Agent MCP integration](agent-mcp-integration/README.md) | TOOL, CAP | Remote MCP transport adapters |
| [Agent code mode](agent-code-mode/README.md) | CAP | Isolated programmatic tool composition |
| [Agent configuration](agent-configuration/README.md) | CAP | Stored data-only definitions, model policy choice |

## Wave V product evolution candidates

Recorded 2026-12-05 by the [Wave V central convergence](../committee/domain-wave-v/portfolio-convergence.md#3-revised-portfolio). Each is an **unlaunched** candidate: product intent plus the condition for revisiting it. None is a work selector, commission or owner decision. Each gets its own folder when it is launched. The twelve Wave IV agent-capability entries above stay as they are. Likely owners are in the [DOM-D01 ownership map](../open/game-domain-decomposition/OWNERSHIP-MAP.md#responsibilities-not-yet-owned-backlog-activation-conditions).

| Candidate | Product intent | Revisit when |
| --- | --- | --- |
| Product Experience | Home (Continue, recent), My Stories, Details, Play, Library and Storyteller screens as one coherent UX. May start at low resolution early, to check the backend contracts | Owner chooses; at the latest when the first-playable E1s are ratified |
| Library product | Discover, create, import, collaborate on, share and reuse collections in stories; catalogue and curation over Document Collections | Collections collaboration E1 and live public (O1) ratified |
| Explicit published snapshots | Publish an exact version publicly while newer edits stay private (complements live public, O1) | Users need it |
| Per-document sharing | Share one document inside a larger collection (O3) | Collection-level sharing shipped |
| Desk inventory | Writer's open references, bookmarks, recency, deterministic eviction (Story Play, C6) | First playable works; long stories show rediscovery cost |
| Per-step durable execution | Resume multi-step missions after a worker loss (Wave IV option-4; see [durable agent execution](durable-agent-execution/README.md)) | Multi-step writer missions make losing in-flight work costly (C8) |
| Cooperative play | Invitations, membership changes, designated-player decisions, absence | Solo progression works |
| Advanced participation | Voting, simultaneous intentions, delegated control | Co-op needs richer interactions |
| Story forking | Exact historical reconstruction, independent continuity | Stable publication checkpoints exist |
| Public story reading | Read-only public or shared stories (COP-01) | AUTHZ-D02 ratified; owner wants it |
| RPG mechanics | Supported ruleset resolution, dice, rule-governed outcomes | Narrative play works |
| World state | Protected entities, attributes, resources, possessions | The first mechanic needs authoritative state |
| Time and activities | Fictional time, durations, autonomous progression | First timed gameplay requirement |
| Cooperative funding | Sponsor, individual or shared spending | Before real cooperative generation |
| Prepared experiences | Reusable authored story setups and starting situations (with Content Packages) | Stories and Collections contracts stabilize |
