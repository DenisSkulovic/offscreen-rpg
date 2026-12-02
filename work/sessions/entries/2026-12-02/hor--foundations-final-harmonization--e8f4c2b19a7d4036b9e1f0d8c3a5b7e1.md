# HOR | Foundations final harmonization

**When:** 2026-12-02  
**Baseline:** `096f8b91bafe69fa5a77a8fce3f22edf653ccf5c`  
**Authority:** owner HOR direct-main exception  
**Scope:** `packages/foundation/*` verification layout, cache/db defect repair, runtime-logging module split, object-storage test layout, shared foundation README.

## Integrated

- Cache `public/exports` resolves package root five levels above compiled `build/cache-tests/test/unit/public/`.
- DB integration import and compiled fixture/migration paths corrected; `test` builds before unit offline suites; migration journal expectation aligned to thirty repository entries.
- `packages/foundation/README.md` documents common test layout, scripts, and `.mjs` exceptions.
- Object Storage tests moved to `test/unit/` and `test/fixtures/`; README consumers updated for Document Versioning portability path.
- Runtime Logging split into `event.ts`, `error.ts`, `admission.ts`, `destination.ts`, `logger.ts` with defensive construction, enum field sentinels, single level/message JSON keys, and strict Pino destination framing.
- Document Versioning fixture and integration import paths reconciled to `dist/encoding/*` and sibling `object-storage` layout.

## Verification

Isolated temporary project (`/tmp/foundations-harmonization-proof`, pnpm `11.19.0`, lifecycle scripts disabled):

| Package | build | typecheck | test |
| --- | --- | --- | --- |
| cache | PASS | PASS | PASS 110/110 |
| db | PASS | PASS | PASS 128/128 |
| runtime-logging | PASS | PASS | PASS 25/25 |
| object-storage | PASS | PASS | PASS 10/10 |
| document-versioning | PASS | PASS | PASS 132/134 (2 portability scenarios: expected `missing`, observed `unavailable`) |
| temporal-runtime | PASS | PASS | NOT RUN full suite in isolated tree (`probe.test.mjs` needs repo `infra/`); client+host 34/34 PASS without probe |

Root workspace install remains blocked by missing `@offscreen/game-authority` consumer; proof method above is authoritative for this slice.

## Remaining

- Document Versioning portability anchor-absent and empty-root child scenarios (`missing` vs `unavailable`).
- Temporal `probe.test.mjs` requires full repository checkout for `infra/platform/temporal` qualification import.