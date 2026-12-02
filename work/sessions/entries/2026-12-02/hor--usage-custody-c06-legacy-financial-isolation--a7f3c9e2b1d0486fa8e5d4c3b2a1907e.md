# HOR-C06 | Isolate legacy financial custody

**When:** 2026-12-02  
**Baseline:** `9fea9c0e1bfd8a4339b7238e94d301fc47ba6006`  
**Authority:** owner HOR direct-main exception  
**Scope:** split `legacy-facts.ts` from `legacy-cutover.ts` under `src/history/`; consumer import realignment; README; no SQL, lock, CAS, validation or refusal semantic changes.

## Integrated

- `src/history/legacy-facts.ts`: `LegacyRowFacts`, legacy fact verification types, evidence validation, row normalization/digest, `digestLegacyRow`, `createLegacyFactVerifier`, `resolveLegacyFactLocked`, `verifyNoLegacyUnresolvedExposure`.
- `src/history/legacy-cutover.ts`: quiescence, history digest, claim planning, `planLegacyCutover` only.
- Admission/dispatch import unresolved-exposure guard from `legacy-facts`.
- Projection (`legacy-history`, `history`, `contracts`) import verifier port from `legacy-facts`.
- `tools/verification` `fixture-db.mjs` and `qualify.test.mjs` compiled import paths updated (no compatibility wrappers).
- README distinguishes historical liability enforcement from administrative cutover planning.

## Final `src/history/` layout

| Module | Lines |
| --- | ---: |
| `legacy-facts.ts` | 625 |
| `legacy-cutover.ts` | 447 |
| `legacy-history.ts` | 311 |
| `history.ts` | 774 |
| `new-history.ts` | 364 |

## Remaining legacy dependencies

`@offscreen/story-persistence` storyteller/generation tables: `legacy-facts.ts` (attempt/operation/generation reads for facts), `legacy-cutover.ts` (quiescence and history digest), `legacy-history.ts` and `history.ts` (projection and lane-wide probes). No Story Engine import.

## Verification

`pnpm --filter @offscreen/usage-custody typecheck` PASS  
`pnpm --filter @offscreen/usage-custody build` PASS  
Offline custody suite **337/337** PASS.

Cross-package `tools/verification` custody suites: **NOT RUN** (out of package script scope; import tables updated only).

`git diff --check`: clean.

## Publication

Published SHA: `945016c1180d48bbe6c38b725abafa3e0f3448be` on `origin/main` (matches remote HEAD).