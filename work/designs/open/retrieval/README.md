# RET-D01 | Knowledge Retrieval

**Standing (2026-12-05):** launched (prepared) by the Wave V central owner in the [central convergence](../../committee/domain-wave-v/portfolio-convergence.md#c7--retrieval-is-its-own-investigation) at `main` `d80361bca616a88450a8b5344b42cb0a55120f38`. The investigation has no draft yet. It is not frozen, ratified or commissioned. No index, extension, provider (embedding or otherwise), paid call, schema or package is authorized.

## Why this exists

The owner wants the writer, and later human users, to investigate large bodies of text effectively: a collection of 1,000 pages is roughly 400k tokens, far beyond any prompt. Correctness comes before efficiency. Metadata search is not enough. The discriminating case, supplied earlier by STO, is **finding an old promise that appears only inside the body of a historical passage**. Until now nobody owned this: Document Collections deliberately refused to invent search architecture, and Storyteller is now a profile domain.

## Target

A retrieval capability over **exact immutable document versions** that returns bounded, authorized leads with exact source ranges, plus a tool shape a writer agent can use well.

- **Authority stays with the source owner.** Document Collections (and any later source owner) decides membership, exact edition and current access. The index is a derived, rebuildable representation, never an access or content authority.
- **Authorization comes before visibility.** No title, path, snippet, count or ranking influence may come from documents the caller cannot currently read at the exact pinned edition. Results are rechecked before disclosure.
- **Exact sources.** Results point to `(source, document, version, UTF-16 range)` using the [range contract](../library/COLLABORATION.md#82-exact-source-and-range-contract-offered-to-retrievalstowsp) that Collections offers. A search hit is a lead, not proof; a miss does not prove absence.
- **Historical pins.** Search respects the story's pinned edition, not the latest one, and reports coverage that is missing or stale instead of substituting.

## Investigate, in this order

1. **Need:** concrete queries from the writer's opening and continuation work (with CAM-D01): exact names and aliases, indirect concepts, callbacks to old passages, multi-source questions, contradictions, missing evidence.
2. **Baseline:** bounded navigation (list, outline, range read) plus **PostgreSQL full-text search** over immutable version content, sections or chunks, with heading-aware chunking derived from Markdown. Measure recall on the evaluation set before adding machinery.
3. **Only if the baseline measurably fails:** compare trigram, BM25-style ranking or a maintained extension, then semantic or hybrid retrieval (pgvector, embeddings, reranking). Embedding generation is a paid provider call and needs a separate authorization.
4. **Index lifecycle:** build on version creation or lazily, its size, staleness, rebuild, edition-scoped filtering, and cost of the authorization join.
5. **Agent tools:** `search` and `read` shapes, result budgets and pagination, bound through Story Play's tool composition (no model-chosen scope or identity).
6. **Placement:** a module inside `platform/document-collections`, or `packages/platform/retrieval`. Choose by actual cohesion and dependency closure. Generic: no game vocabulary.

## Evaluation set (design deliverable)

A small, rights-clean, provider-free corpus with labelled questions covering exact name, alias, indirect concept, body-only historical promise, multi-document answer, contradiction, true absence, private vs public isolation, revocation between search and read, and index staleness after a new edition. Measure correctness, evidence attribution and recall first, then latency, context size and cost.

## Boundaries

- **Not on the first-playable critical path:** a story's own collection is small enough for bounded list and range reads. Target landing before stories can attach large reference collections (STR-07).
- No vector database, graph database, retrieval framework or new service assumed. Do not copy copyrighted material into fixtures.
- Counterparts: [LIB-D01](../library/README.md) (source lanes, ranges, current authority), [CAM-D01](../campaign/README.md) (writer queries and tool binding), [FND-D01](../foundation-integration/README.md) (any paid embedding path), [AUTHZ-D02](../collaborative-access/README.md) (filtering semantics).

## Exit

A bounded E1 that includes: measured baseline results on the evaluation set; selected placement and index lifecycle; authorization-filter proof cases; and the agent tool contract. Then independent review and owner ratification under the [design method](../../../../.agents/rules/target-driven-renewal.md).
