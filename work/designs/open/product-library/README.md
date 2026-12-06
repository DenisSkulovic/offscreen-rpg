# PLIB-D01 | Product Library

**Standing (2026-12-05):** owner explicitly launched PLIB-D01, Wave VI, at inspected `main` `e17001ae3cb10fd05d32662a259ec2ea894d6016`; R3 packet compatibility refreshed at `da55e54068097e1664d30ece89b12fe7813b95ec`. [E1 candidate](E1-CANDIDATE.md) proposes the exact reference selection, member-scoped archive and shared read-only reader seams over existing owners; broader collection-management vision below is preserved. Owner authorization refresh at `035b26829ace05ce8819be1b2df8db02d91cfcdf`: OD-5 approved and WVW-01/03/05 commissioned (not PLIB). [E1 convergence R1](E1-CONVERGENCE-R1.md) at `c4df607bc` refines H1 and counterpart offers; [Current E1 counterpart reconciliation](E1-CANDIDATE.md#author-convergence-at-1c6833eb-2026-12-05) records reciprocal FSX/DWB design-author alignment, DUR foundation semantics and SCP compatibility at `1c6833eb`; H1 exact committed-state/history contract, H2/G06 and defense remain open. Owner explicitly defers spoiler-specific P1/CF-6/C1 and metadata for the developer POC (2026-12-05; [E1 §1](E1-CANDIDATE.md#1-target-and-scope)); production spoiler intent retained for a later evolution. No peer or owner architecture ratification inferred. Not frozen, defended, ratified or commissioned. No source, provider call or deployment authorized.

## Target

The user-facing Library: managing one's collections and documents, discovering shared and public resources, and reusing them (attaching to stories, copying, organizing). It is distinct from [LIB-D01 Document Collections](../library/README.md), which is the generic versioned storage and permission capability underneath.

## Questions

- Library screens and flows: my collections, shared with me, public discovery, document reading and editing, attaching to a story.
- Organization: folders or tags, recency, and search through [RET-D01](../retrieval/README.md).
- Reuse: distinguish live browse, independent copy and authorized exact-edition adoption by a story. Existing acquisitions survive ordinary source changes/retirement; new acquisition checks current eligibility. Expose reversible retirement/restore rather than cascading ordinary deletion. Provenance is not continuing-use authority. Public current-head and named retained-history policy is owner-selected and reflected in current canonical AUTHZ; activation remains gated by implementation and proof. Storyteller profile discovery/copy belongs its product feature, not a second profile store in Library. See [DOM central review §11](../game-domain-decomposition/E1-REVISED.md#11-central-portfolio-review--ownership-without-unnecessary-coupling-2026-12-05); PLIB-D01 is now launched, not ratified.
- Placement: web feature packages over Document Collections. A domain package only if real product logic appears.

## Inputs

[LIB-D01](../library/README.md), [AUTHZ-D02](../collaborative-access/README.md), [RET-D01](../retrieval/README.md), Stories (in [CAM-D01](../campaign/README.md)).

## Wave VI first-story priorities (2026-12-05)

Recorded by central coordination for [Wave VI](../../committee/first-playable/README.md). Owner launch and E1 standing are recorded above; priorities unchanged. The broader collection-management vision above is preserved and is **not** a prerequisite of the first playable development experience. Prioritize the seams the first story uses: (1) selecting up to four adoptable reference collections at story creation (exact edition, LIB adoption validation, CAM configuration pins); (2) reading the story archive and browsing all permitted committed story documents and exact history in the authorized developer POC, without spoiler filtering (WVW-08 archive amendment through central); (3) a read-only document view shared with the [Developer Story Workbench](../story-workbench/README.md) where authorized.

**Current candidate (2026-12-06, corrected R1 §16):** [E2 consolidated candidate](E2-CANDIDATE.md), produced by [central Wave VI convergence](../../committee/first-playable/CONVERGENCE.md). Earlier E1 records remain provenance; where they conflict, E2 and the convergence record control. Not ratified or commissioned.
