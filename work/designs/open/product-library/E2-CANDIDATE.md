# PLIB-D01 | E2 consolidated candidate — Product Library (first-story slice)

**Standing:** central convergence 2026-12-06, basis `main` `d55b89ac9`. Consolidates [E1](E1-CANDIDATE.md) §§1, 3–6, 8–9 (POC scope after the owner spoiler deferral); R1 and spoiler alternatives remain historical. Not ratified or commissioned. Shared contracts: [central convergence](../../committee/first-playable/CONVERGENCE.md) §4, §11.6, §3.


> **R1 corrections (2026-12-06, after independent review):** No change from R1. See [CONVERGENCE §16](../../committee/first-playable/CONVERGENCE.md#16-r1--response-to-the-independent-review-2026-12-06); §16 controls where it differs below.
## Selected
- Optional exact reference editions (0–4) at creation over LIB adoption; recheck at T0.
- Committed archive and document history read through Story Play with current `can_read`; exact edition/version, never latest substitution; foundation and authored opening included.
- WVW-08 T05 gains document history; `story_publication_document` kept without `disclosure`.
- Shared read-only viewer with DWB; separate authority. Unfiltered archive restricted to the POC deployment; broader Library vision preserved.

## Physical footprint (proposed)
```text
apps/web/app/(authenticated)/stories/[storyId]/archive/page.tsx   NEW
packages/web/library/                                             NEW reference picker + archive screens
packages/web/document-viewer/                                     NEW (shared with DWB)
packages/domain/story-play/src/publication/archive.ts             MOD (WVW-08 T05)
```
