# WIKI-D01 | Documentation and knowledge architecture

**Standing:** owner-ratified bounded editorial evolution, 2026-12-04. **Kind:** renewal. [Owner decision](OWNER-ACCEPTANCE.md) · [Construction group](../../../changes/open/knowledge-architecture/README.md). WIKI-D01-01 Ready; WIKI-D01-02 Ready (H01/H02 resolved in [focused rereview](../../../changes/open/knowledge-architecture/READINESS-REVIEW.md#pass-02--focused-impact-only-rereview)). No construction commission.

**Reviewed historical candidate (ratification bounded by owner decision):** [E1 draft](E1-DRAFT.md) · [Corpus inventory and evidence](INVENTORY.md) · [Pass 2 product coherence and recovery](SEMANTIC-REVIEW.md).

**Independent review (candidate-bound):** [candidate-bound evolutionary verdict](INDEPENDENT-REVIEW.md) at `b0b547b88a04a86025d4d01b3f501b04d4a81f19`.

## Owner intent

Make the repository a useful living, interlinked wiki for both humans and agents, with a coherent product vision rather than a mixture of accepted product ideas, raw concepts, retired implementation details and confident-sounding noise. Inventory what actually exists, distinguish the intellectual maturity and authority of individual claims, and identify concepts that need interpretation, reconciliation or further design. Preserve valuable ideas and their provenance; make it easy to discover the correct owner and related concepts. Do not invent product behavior by editorial cleanup.

## Investigation and decisions

- Inventory the current documentation corpus: product, technical, architecture, decisions, runbooks, research/evidence, raw owner inputs, code-adjacent READMEs and planning/history boundaries. Record actual paths, purpose, authority, freshness, backlinks, duplicates, contradictions and dispositions. Cover the whole corpus at an inventory level; prioritize semantic reading of core product concepts and dependencies, not equal-depth review of every historical file. State coverage and gaps.
- Read core product concepts together. Establish how campaigns, scenes, narrative, characters, fictional time, decisions, Library/Workbench, forks and Storyteller relate, as applicable to the actual corpus. Identify inconsistent definitions, hidden assumptions, obsolete architecture dependencies and apparently sophisticated ideas that become incoherent in combination. Separate observed contradiction from hypothesis and unselected concept. Refer material product choices to the owner; do not ratify them yourself.
- Propose a small Markdown-compatible notation for page and section/paragraph-level annotations, inspired by Wikipedia maintenance templates. Distinguish authority (accepted intent, candidate concept, historical evidence) from maintenance need (outdated, needs rework, needs tracing, needs further design, contradiction). These are candidates, not a preselected taxonomy. Prefer a few stable labels, brief reasons and links to the relevant owner/question; avoid elaborate metadata registries, status bureaucracy or false authority from presentation. Demonstrate representative real article excerpts before/after, including mixed-standing sections.
- Design readable navigation, cross-references, backlinks, concept glossary/ownership and a way to find outstanding questions without duplicating specifications. Compare plain Markdown/GitHub facilities and established docs tooling with actual needs; no mandatory new documentation website, custom renderer or search engine.
- Assess the existing `wiki:*`, documentation health/link tooling, indexes and retrieval/graph evidence. Determine what is useful, redundant, misleading or obsolete. WIKI owns documentation semantics, annotation/navigation conventions and requirements for docs checks; MONO owns shared script/CI/task integration. Agree a single writer before implementation.
- Produce a practical staged cleanup plan: retain, clarify, merge, relocate, supersede, archive, or propose removal. Preserve unique product intent, unresolved obligations, exact Git provenance and useful historical evidence. Do not delete based on age or broken links alone. No sweeping rewrite or deletion before owner review. Keep current foundation construction documentation under its existing owners.

## Existing inputs

- [Documentation entry](../../../../docs/README.md), [product](../../../../docs/product/README.md), [technical](../../../../docs/technical/README.md), [repository geography](../../../../REPOSITORY-STRUCTURE.md), [workflow](../../../../WORKFLOW.md), [STATUS](../../../../STATUS.md), [design catalog](../../README.md).
- Inspect actual `docs/`, `research/`, `evidence/`, `work/` and code-adjacent documentation. Raw owner material is linked from the design catalog; trace rather than overwrite it.
- [Repository tooling](../../../../scripts/repo-tools/README.md) records historical wiki retrieval limitations. Inspect actual wiki tools and root scripts; do not assume past evidence remains current.
- Counterparts: MONO-D01 (docs tooling/CI interface), all active capability owners (technical meaning), owner (product decisions). Wiki stewardship is not authority to replace another owner's selected contract.

## First milestone

A revision-bound corpus inventory and prioritized semantic findings, a compact proposed wiki convention with real annotated specimens, a navigable concept map, and bounded cleanup/implementation proposals. Show the difference between confirmed facts, accepted meaning, proposed refinements and unresolved questions. Record genuine blockers only for their affected scope; do not stall unrelated design or construction.

## Working method and authority

Original investigation was owner-selected only; the bounded editorial evolution is now ratified as recorded above. The construction group has scope-specific readiness recorded in its group README; neither Change is commissioned. Start from the latest published main; read AGENTS.md, CHATGPT.md, applicable architecture, design, review and placement rules. Report exact inspected revision, coverage, inaccessible evidence and concurrent changes. Prefer established professional tools and native conventions over custom machinery; establish the ordinary baseline using current upstream evidence. Present the smallest coherent target, actual before/after paths, alternatives, material decisions, and proportionate acceptance evidence. Drive the design through owner ratification and implementation planning via the guarded Python handoff route. Keep findings and proposed work in this dossier until accepted; do not silently promote proposed meaning or create a second work selector. Do not modify shared runtime code, manifests, CI, lockfiles, active counterpart dossiers, or operational resources during investigation. Coordinate later implementation with the current main custodian and other Design owners. No destructive cleanup, paid provider calls, deployments or implementation commission follows from selection.
