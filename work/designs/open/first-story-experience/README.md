# FSX-D01 | First Story Experience

**Standing (2026-12-06):** current candidate, independently defended (review A) and ratified by the owner 2026-12-06 at `7aa286d42` (scope: design and canon promotion and construction planning); not commissioned or run. Part of [Wave VI](../../committee/first-playable/README.md); shared contracts in [CONVERGENCE](../../committee/first-playable/CONVERGENCE.md). No source, route or schema change is authorized.

## Purpose

The authenticated player journey for the first story: Home, creation, launch status, play (read and choose), Journal and recovery, as a functional development-grade UI, with the HTTP contract, session-incarnation guard, client-state rules and footprint those screens need.

## Current candidate

[E2-CANDIDATE.md](E2-CANDIDATE.md) is the single self-standing candidate.

[Session isolation investigation](SESSION-ISOLATION-INVESTIGATION.md) (2026-12-07): evidence against parts of §5.2 and §6, awaiting planner and owner decision. It does not amend the candidate.

## Owner direction kept

- One durable launch with separate initialization and opening missions (D-1); production auto-advances, development can hold.
- Profile selection is optional (D-6).
- Home follows the canonical rule: Continue only when exactly one story exists, otherwise My Stories, with no recency state. A personal `last_played_at` is recorded only as an unselected possible later amendment.
- No spoiler UI in the developer POC.
- No simplification of product behavior is adopted; the HOM/STR/PLY register ([STORIES-DIRECTION](../campaign/STORIES-DIRECTION.md)) is retained entirely.

## Open gates

Usage review of the launch composition; browser proof; UI-D01 G06 guarded-route activation; CF-8 canon reconciliation. Details in the candidate §8.

## Provenance

Earlier drafts (E1 and the first consolidated E2) at `a86e04ecc`: [FSX E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/first-story-experience/E1-CANDIDATE.md), [FSX E2](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/first-story-experience/E2-CANDIDATE.md). Historical PX-D01 designs: ratified candidate `202af89fe0efb0678ec48c106405ab8e10bf4ae1` (recover from `5b1e19735e09f975ea2e4b02b402bb274a70c428^`).
