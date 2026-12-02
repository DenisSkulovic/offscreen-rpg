# HOR | Document Versioning readability renewal

**When:** 2026-12-02  
**Baseline:** `2a6640bc52c3c39629b899ff2e0e0c9eb5f53b38`  
**Authority:** owner HOR direct-main exception  
**Scope:** `packages/foundation/document-versioning` source/test organization and narration only; semantics unchanged.

## Integrated

- Restructured `src/` by responsibility (`model`, `validation`, `logical/`, `encoding/`, `storage/`); centralized `MAX_ANCHOR_DISTANCE` in `model.ts`.
- Phase narration on admission, create/revise, delta encode/decode, adaptive selection, reconstruction.
- Tests: eight unit suites, one integration portability suite, fixtures; rollout-era app-closure assertions under `verification/legacy/` (excluded from `pnpm test`).
- README: source map, execution paths, retired Documents reference correction, Content Packages UUID-v5 vs DV UUID-v4 deferred Library obligation.

## Verification

See publication receipt (package build/typecheck/test when workspace deps permit; `git diff --check`).

## Remaining

- Library ingestion identity reconciliation (explicitly deferred).
- Legacy verification suite assumes pre-demolition app paths; historical only.