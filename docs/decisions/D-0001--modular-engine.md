# D-0001 | Modular engine, not an LLM-led chat

**Original decision:** November 2026, recorded 2026-11-16; continuity note 2026-11-19.
**Current standing (2026-12-03):** historical working architecture; its implementation and detailed technical specification were retired in the repository reset. The standing safety rule below remains in force. No successor engine design is ratified by this record.

## Standing safety rule

Do not make an LLM the sole authority for mechanical truth (rolls, clock, inventory or cross-actor effects). The system must enforce authoritative effects and applicable constraints outside the model. This does not require the first playable experience to implement all mechanics, or to have a separate authority service. Authorization and provider spending are likewise not model decisions.

## Historical choice and rationale

The owner selected a modular monolith with PostgreSQL story authority, pure rule capabilities, boundary-driven time, immutable narrative objects and a bounded Storyteller proposing rather than committing. The alternatives rejected then were an LLM-led mechanical chat, universal world simulation, premature event-sourced microservices, and a conventional turn-based CRPG engine as the whole product.

The working topology was to be revisited for a specific shared-world simulation or measured independently hot domains with stable event semantics, not for technology fashion. A later selection allowed an educational Kubernetes and message-broker laboratory without moving mechanical authority or certifying a production architecture.

These are historical reasons to consult when selecting the next design, not instructions to recreate deleted packages or services. The product intent remains in [product](../product/README.md); current design decisions belong in [work/designs](../../work/designs/README.md).

[Original full ADR and continuity note](https://github.com/DenisSkulovic/offscreen-rpg/blob/43cc44b0643e629ea0c7960208b66249b8ea428d/docs/decisions/D-0001--modular-engine.md).
