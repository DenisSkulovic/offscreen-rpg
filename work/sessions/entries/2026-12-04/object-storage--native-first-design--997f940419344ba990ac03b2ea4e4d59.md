# OBJ-D01: native-first design investigation

- Date: 2026-12-04
- Reviewed published main: `f2cb74638afd9e74da67c32d34fd752f6d958a3c`.
- Design: `work/designs/open/object-storage/E1.md` (proposed, not ratified, not Ready, not commissioned).
- Existing package already uses native S3 conditional PUT and bounded GET. Preserve byte transport; simplify borrowed client lifecycle, full key validation, typed error classification and runtime exports. Keep filesystem adapter for DOC offline portability only, through explicit testing entry.
- Proposed optional SeaweedFS 4.54 on isolated Compose and new deployment-test Kind; separate admin/runtime identity, no runtime delete, no legacy adoption or data mutation. Existing SDK pin retained. No speculative media API.
- DOC owns version semantics and readback; DEV/INFRA own coordinated shared integration. Counterpart agreement and complete caller census remain open. No source or infrastructure implementation commissioned.
- Evidence: source and pinned upstream review only; native qualification and runtime tests NOT RUN. No remote write performed by the designer. Owner applies and publishes scoped design documentation with the guarded handoff.
