# RET-D01 | Knowledge Retrieval

**Standing (2026-12-05):** prepared investigation, recorded by central coordination from the [recovered findings](../../committee/domain-wave-v/recovered-findings.md#27-retrieval-retrieval-investigation). Designer assignment pending owner. Not launched, frozen, defended, ratified or commissioned. No source, schema, index, provider or deployment.

## Target

Generic document search, navigation, indexing and evidence retrieval over exact, immutable text from Document Collections and other authorized sources. The goal is for writers, agents and users to find relevant knowledge and cite exactly where it came from.

## Questions

- **Baseline:** what PostgreSQL lexical (full-text) search achieves on a representative evaluation set before adopting any external engine or vector store, and where semantic retrieval adds measurable value.
- **Results:** exact authorized source references (collection, document, version, UTF-16 range), never copied text without provenance.
- **Authorization:** every query is filtered by the caller's current access; indexes are derived data and never a source of authority.
- **Consumers:** the Story Play writer's tools, Product Library search and agent context assembly. Optional [delegated collection research](../../backlog/agent-delegation/README.md#wave-v-consumer-hypothesis--delegated-collection-research-2026-12-05) is a further consumer hypothesis: reuse the same bounded navigation/search (including exact body/grep-like queries where justified) and exact range reads for parent and child; no special research backend or delegation launch. Compare direct lookup with compact child evidence handoff.
- **Placement:** a package or a capability of Document Collections, chosen by the standard-first rule.

## Inputs

[LIB-D01](../library/README.md) exact source and range contract; [CTX-D01](../agent-context/README.md); [TOOL-D01](../agent-tools/README.md).
