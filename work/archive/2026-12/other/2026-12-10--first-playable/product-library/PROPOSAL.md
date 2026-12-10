# PLIB-D01 | Product Library

**Standing (2026-12-06):** current candidate, independently defended (review A) and ratified by the owner 2026-12-06 at `7aa286d42` (scope: design and canon promotion and construction planning); not commissioned or run. Part of [Wave VI](../INITIATIVE.md); shared contracts in [CONVERGENCE](../CONVERGENCE.md). No source, provider call or deployment is authorized.

## Purpose

The user-facing Library: managing one's collections and documents, discovering shared and public resources, and reusing them (attaching to stories, copying, organizing). It is distinct from [LIB-D01 Document Collections](../../2026-12-10--domain-capabilities/document-collections/PROPOSAL.md), the generic versioned storage and permission capability underneath. Inputs: LIB-D01, [AUTHZ-D02](../../2026-12-10--domain-capabilities/collaborative-access/PROPOSAL.md), [RET-D01](../../2026-12-10--domain-capabilities/retrieval/PROPOSAL.md), Stories in [CAM-D01](../../2026-12-10--domain-capabilities/campaign/PROPOSAL.md).

## Current candidate

[E2-CANDIDATE.md](E2-CANDIDATE.md) is the single self-standing candidate. It selects the first-story slice: the reference picker (0–4 exact editions), the committed archive and exact document history in Story Play, and the shared document viewer.

## Owner direction kept

- The broader Library vision (my collections, sharing, discovery, document management, reuse) is preserved as named future evolutions and is not a prerequisite of the first playable development experience.
- Spoiler functionality is deferred for the developer POC (owner, 2026-12-05); production spoiler intent is retained for a later evolution.
- Reuse stays distinct: live browse, independent copy and exact-edition adoption. Public current-head and named retained-history policy is owner-selected in the canonical AUTHZ; activation is gated by implementation and proof.

## Open gates

PLIB-H1 (exact publication, edition and history contract with CAM and LIB); PLIB-H2 (guarded session incarnation, shared with FSX); the additive catalogue and document-history reads; native proof (candidate §9).

## Provenance

Earlier drafts at `a86e04ecc`: [PLIB E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/product-library/E1-CANDIDATE.md), [E1 convergence](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/product-library/E1-CONVERGENCE-R1.md), [E2](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/product-library/E2-CANDIDATE.md).
