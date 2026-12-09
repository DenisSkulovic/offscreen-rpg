# STO-D01 | Storyteller Profiles

**Standing (2026-12-09):** the [E2 consolidated design](E2-CONSOLIDATED.md) was **owner-ratified on 2026-12-05 at bounded scope** ([E2 ratification §10–11](../../committee/domain-wave-v/E2-RATIFICATION-CANDIDATE.md#11-ratification-owner-decision-2026-12-05-reviewed-candidate-3904ba3c1)): architecture, package ownership, product direction and the selected mechanisms. Its SQ rows (STO-E2-D1 Mastra versioned skills) stay conditional on their named proof. E2 carries the product journeys, collaboration rules, mutation contract and story use of the [E1 profile candidate](E1-PROFILES-CANDIDATE.md) (§1, §4–§6, §8); E1's Text Versioning storage for profile bodies is replaced by E2's immutable PostgreSQL revision rows and is not revived.

The accepted requirements are promoted to their homes: player-facing behavior in [reusable profiles](../../../../docs/product/storyteller/profiles-and-settings.md#reusable-profiles), the package requirement set and known gaps in the [Storyteller package](../../../../packages/domain/storyteller/README.md#requirements), and cross-package authorization in [selected resource authorization](../../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1). This dossier keeps design history and rationale.

**Built at source scope:** WVW-03 (profiles, sharing, copy, skills; joined `abe70cee8`) and W6-02 (built-in publication, creative defaults, selectable list and default; [archived](../../../changes/archive/2026-12/other/2026-12-07--w6-02-storyteller-builtins/CHANGE.md)). **Open:** public visibility, archived-profile discovery, complete history paging, portraits, profile management routes and screens, W6-02 G03 group acceptance, and current-source qualification. Account closure, takedown, erasure and retention have no selected owner. No activation, deployment or spend is authorized.

Earlier [direction](PROFILE-DIRECTION.md), [profile custody](PROFILE-CONTRACT.md) and [writer E1](E1-DRAFT.md) are historical evidence; the 7- and 12-case specimens do not prove the selected design.

## Shared writer walkthrough continuation (2026-12-05)

Use [creation](../../committee/domain-wave-v/walkthroughs/01-story-creation.md) and [opening](../../committee/domain-wave-v/walkthroughs/02-opening-passage.md) to show a concrete profile created/copied/selected before story start, exact instructions and effective creative controls delivered to the writer, distinct from trusted platform rules, task assignment and reusable writing/document skills. Compare two genuinely different profile voices using the same capabilities; no profile-granted tools, spend or permission. Preserve copy-first and candidate pinned selection/ordinary lifecycle semantics. CAM owns actual creative setup/continuation and authoring workflow; STO owns profile shape and contribution, not execution or another generic skill store. Reconcile text-first examples and creative control meaning without imposing mandatory data ontology. See [shared standing](../../committee/domain-wave-v/walkthroughs/README.md); existing proof/ratification remains.

## Target

A reusable game-facing creative profile resource: built-in and custom Markdown personalities, stable identity, immutable revision and presentation metadata, catalogue, controlled editing, independent cloning (copy first before using somebody else’s custom profile; no origin dependency), collaborative owners/editors/readers and live read-only public access. Profiles exist independently of stories and agents. Generic Agents executes the configured writer; Stories owns exact assignment and switching; Story Play owns game-specific writer composition, mission capture and authoritative publication. Built-ins use explicit idempotent Git-to-runtime publication, not startup seeding or per-story copies.

## Depends on / owned elsewhere

Reuse the existing DB, Object Storage (for the portrait, not built) and canonical AuthN subject through owner-authorized operations; native object storage gates held. [LIB-D01](../library/README.md) coordinates common live sharing semantics, not compulsory profile membership. Prepared [AUTHZ-D02](../collaborative-access/README.md) owns future shared policy convergence; [RET-D01](../retrieval/README.md) receives earlier creative retrieval requirements through central custody. Neither is launched here. [DOM-D01](../game-domain-decomposition/README.md), CAM-D01 and FND-D01 coordinate exact new-selection admission, frozen continued story use, switching and historical attribution, graph and sharing AUTHZ. Agents, Models, generic retrieval and [WSP-D01](../workspace/README.md) remain story-operation capabilities, not mandatory profile dependencies. No funded path, production sharing or deployment implied.

## Existing material to reconcile (inputs, not blueprints)

- Product intent: [behavior and quality](../../../../docs/product/storyteller/behavior-and-quality.md), [memory and continuity](../../../../docs/product/storyteller/memory-and-continuity.md), [profiles and settings](../../../../docs/product/storyteller/profiles-and-settings.md). Archived [Storyteller Mission E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/3d1c7b381e3695fa0bbcf0a10d042e2837d43f33/work/designs/archive/storyteller-mission/README.md) is historical evidence only.
- Package convention: [package architecture](../../../undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md). Reset context: [RESET-RECORD](../../../undertakings/open/human-ownership-renewal/RESET-RECORD.md).
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` under `work/designs/open/` (historical input only).

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## Prior launch investigation scope (historical input)

The original creative-execution investigation below is preserved as evidence; current priorities and counterpart offers are in [PROFILE-DIRECTION.md](PROFILE-DIRECTION.md). Do not freeze or commission the earlier allocation.

1. Establish actual creative/product requirements with the owner: Story Prompt, optional prepared material, variable narrative form/participation, sparse continuity, voice, invention authority, investigation and meaningful distinct intentions. Begin opening and continuation design; no fixed researcher/planner/critic chain, permanent NPC agents, universal protagonist or compulsory drama. Consider direct one-call missions where sufficient; disposable headless context is the default selected foundation, not a permanent chat.
2. Inspect actual Wave IV Agents exports, context/limits/manifest/tool/skill contracts and evidence. Use the existing native AI SDK-oriented harness; no second loop, generic memory framework, financial or provider recovery layer. Select the minimal mission input, scoped tools, prompts/skills, context sources, bounded outputs and proposal validation. A tool delegates actual authorized operations; model inputs cannot grant authority. Do not add generic capabilities simply for hypothetical use.
3. Compose generic Library pinned/reference views and independently writable private Workspace artifacts. Design game-specific meaning (admitted fact, attributed belief, possibility), selective knowledge proposals and source references outside generic owners. No scratch-to-canon write-through or automatic publication. Agree selected outputs and atomic admission with CAM/DOM; preserve exact historical context and no implicit mutation of mechanics, clocks, resources or spend.
4. Provide consumer requirements to FND-D01 early: exact generation mode, structured/plain outputs, limits, model policy, durable task and recovery, effects, preview/streaming if genuinely required, privacy and C01/H02. No real-provider call; scripted/provider-free proof only within authorized scope. Do not import private Models or invent a parallel paid path.
5. Prepare conventional candidate source tree and representative TypeScript, actual public interfaces/ports and dependency DAG; no app imports or circular domain dependencies. Record open product decisions and counterpart offers; freeze only after indispensable DOM/CAM/LIB/WSP/FND semantics converge. Independent defense and visual owner briefing before ratification, no implementation commission.

## Parallel launch

Read current AGENTS.md, CHATGPT.md, applicable architecture/design/security/engineering rules and [Wave V coordination](../../README.md#wave-v--domain-and-reusable-application-capabilities). Start creative behavior and actual foundation-consumer investigation on individual launch; write only this dossier via guarded handoff. Do not choose other game owners' state or generic package internals. Continue within authorized design scope, not construction.

## Status log

- 2026-12-03 — folder created; vision moved here from the Human Ownership Renewal undertaking.

## Recovered inputs (2026-12-05)

For evaluation by this dossier's designer, against the product vision. These are inputs, not decisions, and they change no existing requirement: §2.4 built-in publication, one persistence model, pinned revisions, versioned metadata, clones with provenance, no authority from instructions; §1 former open owner question on continued use after unsharing, now resolved for external custom profiles by copy-first reuse. Source: [recovered findings](../../committee/domain-wave-v/recovered-findings.md). Rejected material is listed in its §4.
