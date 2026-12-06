# FSX-D01 | First Story Experience

**Standing (2026-12-05):** owner explicitly launched FSX-D01 for [Wave VI](../../committee/first-playable/README.md). Dedicated designer: ChatGPT (read-only). [E1 candidate](E1-CANDIDATE.md) at inspected `main` `035b26829ace05ce8819be1b2df8db02d91cfcdf` is an author proposal for counterpart convergence, not frozen, independently defended, ratified, commissioned or qualified. No source, route or schema change is authorized.

## Target

The authenticated player-facing journey for the first story: Home, creation, initialization progress, ready, play (read and choose), history and recovery, as a functional development-grade UI. Own the concrete HTTP command and read contracts the screens need and the split between client and server state. Start from the [central walkthrough](../../committee/first-playable/JOURNEY.md); its routes and payloads are proposals, not decisions.

## Questions

- **Screens and routes:** `/home`, `/stories/new`, `/stories/[id]` (phase-driven), `/stories/[id]/history`; landing and sign-in callback changes; prompt preservation across sign-in. Loading, empty, error, held and failed states per UI-D01 conventions.
- **HTTP contracts (NestJS):** list stories, launch (client-minted ID, idempotent `PUT`), launch status, story snapshot, decision `PUT`, opening Start (dev only), publications/archive, selectable profiles, prompt templates, adoptable references, quote. Status codes, error bodies, replay and conflict semantics, consistent with the canonical [HTTP contract](../../../../docs/technical/platform/http-api-and-client-contracts.md) principles (operation identity, 202 vs committed, GET truth, SSE hints).
- **State ownership:** server components for first render; TanStack Query only where client server-state is needed (launch/decision polling fallback, SSE-driven invalidation); no client store of committed story state; no Next route handlers duplicating API logic.
- **Reconciliations to present (owner decisions in the central README):** D-1 single launch vs dev hold, D-5 Home recency, D-6 profile selection, spoiler preference persistence (WVW PD-11).
- **Placement:** web feature package(s) under `packages/web/` and thin Nest modules; confirm against the [architecture laws](../../../../.agents/rules/architecture-boundaries.md).

## Requirements to preserve

Canonical [entry-and-onboarding](../../../../docs/product/experience/entry-and-onboarding.md) (one durable launch, truthful states, reconnect by the same operation, 24,000 UTF-16 premise, no mandatory preview/title/wizard/Start gate in the target flow), [play-and-decisions](../../../../docs/product/experience/play-and-decisions.md), [return-and-journal](../../../../docs/product/experience/return-and-journal.md), [navigation-and-stories](../../../../docs/product/experience/navigation-and-stories.md); the HOM/STR/PLY register in [STORIES-DIRECTION](../campaign/STORIES-DIRECTION.md) (§ lines 32–61, retained entirely). Historical PX-D01 designs: recover from `5b1e19735e09f975ea2e4b02b402bb274a70c428^` (ratified candidate `202af89fe0efb0678ec48c106405ab8e10bf4ae1`).

## Coordination

CAM (Stories/Story Play operations and read surfaces; CF-1, CF-2, CF-7), SCP (catalogue reads), PLIB (reference selection, archive browse), LWP (player progress tier), DUR (quote and consent UX, retry eligibility), UI-D01 (conventions), AUTHZ (dev capability boundary for the hold).

**Current candidate (2026-12-06, corrected R1 §16):** [E2 consolidated candidate](E2-CANDIDATE.md), produced by [central Wave VI convergence](../../committee/first-playable/CONVERGENCE.md). Earlier E1 records remain provenance; where they conflict, E2 and the convergence record control. Not ratified or commissioned.
