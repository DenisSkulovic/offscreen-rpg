# HOR-D02 | Documents legacy persistence retirement

**When:** 2026-12-02  
**Baseline:** `efcdb3844f999ef393e56c1edc294c33af402989`  
**Authority:** owner HOR direct-main exception  
**Scope:** retire `@offscreen/documents`; content preparation only in `@offscreen/content-packages`; API refuses legacy document/default-rule env modes.

## Integrated

- Deleted `packages/foundation/documents/` (recovery provenance: baseline SHA above).
- Content Packages: `prepare*` APIs, `source-schema.ts`, colocated markdown helpers, no `DocumentStore`.
- API: removed document-store/default-rules startup; added `refuseLegacyDocumentModes`.
- Retired twelve api-integration Documents-dependent tests/helpers; reconciled `storyteller-suite`, `px-e1-host`.
- Retired fixture import/read scripts and Turn03 fixture-pins verifier; content-bootstrap image entrypoint fails closed.
- Workspace inventory: removed `documents` row from `packages/README.md`.

## Verification

- `git diff --check`: recorded at publication.
- Content Packages package test: see publication receipt (deps permitting).
- Tracked executable import census: no `@offscreen/documents` in apps/tools/packages source (excluding historical `work/`/`docs/`).

## Remaining

- Library ingestion of prepared bundles (explicitly deferred).
- Demolished runtime consumers (`story-engine`, etc.) remain out of HEAD; unrelated to this slice.