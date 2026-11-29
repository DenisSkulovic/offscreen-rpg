# Agent engineering harness | E1 operating architecture

**Standing:** OPEN, independently DEFENDED at `15b33b287b2f6a52d5b5a6a1d896c530fe1d0ba1` ([committee pass 01](committee/pass-01.md)); zero Critical/High findings, five Medium and one Low. Owner ratified the selected evolution on 2026-11-29; target direction promoted to HARNESS, not activated. Concrete migration draft 01 prepared; semantic and consumer reconciliation before readiness is in progress; implementation not commissioned. **Owner:** repository owner; designer: owner with ChatGPT; independent reviewer: ChatGPT, separate review context. **Baseline:** `main@de6417da7a035f06bd18c9da35e368b1e84567a1`, lean committed snapshot exported 2026-11-29 13:47:50 UTC, clean at export. Local state after export is not observed.

**Posture:** evolutionary redesign of the developer-agent operating architecture. Preserve the working engineering process and existing safeguards; reason independently about how its knowledge, policies and procedures should be organized. The current implementation is evidence, not the target. Treat changes to shared authority and coordination as material redesign for defense and independent review.

## Purpose and proposed E1 boundary

The owner reports that design, planning, independent review, bounded coding-agent construction, synthesis and owner-led qualification are now working together. Make that system intelligible, consistent across fresh sessions, economical and easier to evolve. A human should be able to explain who owns each rule, which route an agent follows and how a change reaches acceptance without reading the entire handbook.

E1 selects a bounded first evolution: one comprehensible operating architecture, explicit authority ownership and role-specific loading routes, with equivalent client adapters and conservation of current material safeguards. Professional knowledge activation is part of that architecture; exhaustive rewriting or expansion of every knowledge manual is not required for E1. The independently defended boundary is ratified; see [migration planning](MIGRATION.md) for the execution route.

**In scope:** root entrypoints; `.agents` rules, references, roles, skills, assets and knowledge; Cursor and Claude discovery, model/agent policies and hooks; ChatGPT transport and local-custodian workflow; shared work lifecycle, selection and acceptance; interfaces to existing wiki, snapshot, maintenance and verification tools; related studies and inbound references. Evaluate the actual loading and dependency graph, not only the directory layout.

**Excluded:** in-game agents, gameplay or product changes, runtime infrastructure redesign, new retrieval services or indexing vendors, automated agent launchers, subscription/model changes, policy promotion, source edits or paid/live experiments without a separate applicable authorization. Existing engineering work and permissions remain unchanged.

## Read by purpose

| Question | Document |
| --- | --- |
| What exists, what has been measured, and what still needs inspection? | [Inventory](INVENTORY.md) |
| How do the current documents link, load and interact with tooling? | [Structural atlas](ATLAS.md) |
| Which operating policies overlap, and what needs to survive? | [Semantic ownership audit](OWNERSHIP-AUDIT.md) |
| What should the next architecture accomplish? What are its alternatives and proof candidates? | [Target hypotheses](TARGET.md) |
| Who owns each operating concern in the candidate? | [Candidate architecture](ARCHITECTURE.md) |
| How would a fresh role actually navigate and act? | [Route specimens](ROUTE-SPECIMENS.md) |
| How should professional memory activate, and what depth is missing? | [Knowledge architecture](KNOWLEDGE.md) |
| How do native clients discover, route, enforce and transport the same work? | [Client architecture](CLIENTS.md) |
| What is the current governing workflow? | [Workflow](../../../../WORKFLOW.md), [AGENTS](../../../../AGENTS.md), [harness](../../../../.agents/HARNESS.md) |
| What is the bounded cutover, semantic conservation and proof boundary? | [Convergence](CONVERGENCE.md) |
| What were the designer's strongest objections and their dispositions? | [Designer defense](DEFENSE.md) |
| What did the independent committee conclude? | [Committee pass 01](committee/pass-01.md), bound to the reviewed candidate |
| What was ratified and how will the exact migration be prepared? | [Migration planning](MIGRATION.md) |
| What prior retrieval experiments must we preserve or reconcile? | [Repository agent workbench](../repository-agent-workbench/README.md) |

## Current review route

Review the proposed target through [architecture](ARCHITECTURE.md), [knowledge](KNOWLEDGE.md), [clients](CLIENTS.md) and [convergence](CONVERGENCE.md); use [route specimens](ROUTE-SPECIMENS.md) for control-flow counterexamples. [Target hypotheses](TARGET.md), inventory, atlas and initial audit are supporting investigation, not extra normative routes. E1 is one coupled policy cutover: splitting the effective authority graph across independent releases would introduce conflicting instructions. Keep the existing evidence corpus on demand rather than make every reader reconstruct the investigation. The design scale signal is exceeded by the combined research/specimen corpus; the review route excludes historical exploration unless needed for a claim. Consolidate rather than add more architecture mechanisms. No size-only blocking rule.

**Next decision / review:** 2026-11-29, finish review of the actual dormant migration draft and full-export consumer inventory in [migration planning](MIGRATION.md#concrete-migration-draft-01-2026-11-29), then freeze the packet for independent implementation-readiness review. The owner selected A1/K1/C1–C6 and P1–P6 at `15b33b287b2f6a52d5b5a6a1d896c530fe1d0ba1` by directing continuation after verdict persistence. The existing governing instructions remain effective until the separately authorized coherent cutover. No construction, live or spend commission. Six nonblocking finding dispositions remain in the immutable [committee receipt](committee/pass-01.md); preserve them in the receiving owners during migration. The old Workbench retirement is conditional, not a prerequisite to the core cutover.

**Later candidates:** broader engineering knowledge coverage, more precise activation from task signals, client-specific quality/cost trials, and selective improvements to existing tools only where evidence warrants them. No new work queue or mandatory governance mechanism.
