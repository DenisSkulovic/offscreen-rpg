# 0001 | A modular engine, not an LLM-led chat

- **Status:** Superseded by [0004](0004-modular-monolith.md)
- **Date:** 2026-11-16
- **Scope:** Architecture
- **Decided by:** Owner

## Context

Storyhand needed an engine shape before its first playable story. A language model can write prose, but it cannot be trusted to keep mechanical truth (rolls, the clock, inventory, effects across actors), to authorize anything or to decide spending. The choice was recorded on 2026-11-16 with a continuity note on 2026-11-19 ([original record](https://github.com/DenisSkulovic/offscreen-rpg/blob/43cc44b0643e629ea0c7960208b66249b8ea428d/docs/decisions/D-0001--modular-engine.md)). Its implementation was later retired in the repository reset.

## Decision drivers

- **Authority outside the model.** Committed effects, permissions and spending are enforced by the system, not decided by the model.
- **Maintainability.** One deployable codebase, without distributed transactions.
- **Evolvability.** The topology can change when a measured need appears, not for fashion.

## Considered options

**A modular monolith with PostgreSQL as story authority, pure rule capabilities, boundary-driven time, immutable narrative objects and a Storyteller that proposes rather than commits.** Keeps mechanical truth in the system and one transaction boundary.

**An LLM-led mechanical chat.** The simplest to start; it makes the model the authority over effects it cannot keep consistent.

**A universal world simulation.** Rich, but it simulates far more than any story needs, at a cost paid on every turn.

**Event-sourced microservices from the start.** Premature: no independently hot domain or stable event semantics existed to justify the operational cost.

**A conventional turn-based CRPG engine as the whole product.** Fixes the product into one genre and mode.

## Decision

We will build a modular monolith in which the system, not the model, holds mechanical truth, and the Storyteller proposes rather than commits.

## Consequences

- The model never becomes the sole authority over rolls, clock, inventory, cross-actor effects, authorization or spending.
- One codebase and one database keep transactions local.
- A specific shared-world simulation or a measured independently hot domain would be needed to justify splitting the topology.

## Revisit when

- A shared-world simulation is selected, or a domain is measured to be independently hot with stable event semantics.

## Realized in

- [Solution strategy](../architecture/solution-strategy.md)
