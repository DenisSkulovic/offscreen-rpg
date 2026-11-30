# LIB-E1-R01 | Exact durable revision identity (corrective, finding H09)

**Status:** DONE (source-accepted; native NOT RUN). Commissioned by owner (FPC-D02 corrective batch 1, 2026-11-30). **Baseline:** `1e4efbdf72618d5b13f2744b6bbf645141417f20`. **Target:** `implementation/library-and-workbench`; branch `change/lib-e1-r01-revision-identity`. Compact corrective Change under the ratified Library architecture; no reopened packet, no new Design. Acceptance claims of LIB-E1-02..11 touching revision identity are **superseded by audit finding H09**; their historical receipts are preserved unchanged.

**Defect:** D01 SHA-256 revision digests are represented as UUIDs in persistence, effect references and Library reference boundaries.

**Binding decisions (planner):**
- `library_member_version.revision_id` and `library_artifact_version.revision_id`: nonnull text, exactly 64 lowercase hex, SQL CHECK constraints.
- `ConfirmedRevisionRef.revisionId` is SHA-256, not UUID. documentId, artifact/membership version IDs, root/stage/permit IDs remain UUID identity domains.
- Additive tracked migration through the existing Drizzle workflow; preserve history; no conversion of existing UUIDs into digests (no accepted native/customer data). Stop on real history collision or existing data needing a decision. Native migration qualification stays held (LIB-E1-12).
- Delete the navigation hyphen-strip/zero-pad conversion; validate and return the stored exact digest. Never manufacture one.
- Do not modify the D01 codec or accept UUID aliases.

## T01 | Persistence and effect-reference representation
Read: `packages/domain/library/src/persistence/schema.ts` ~179–235, 500–566; `src/internal/effects.ts` ~19–23; `src/contracts/identity.ts` ~76, 328; `packages/foundation/document-versioning/src/document-versioning.ts`; SCHEMA §2.2. Write: those Library source paths plus the additive migration/journal/snapshot per the existing workflow.

## T02 | Correct all revision-reference boundaries
Exact paths: `src/server/publication.ts` ~1595, 3591, 3788 and adoption insert/read; `src/server/reference-releases.ts` ~1121, 1789; `src/server/workbench.ts` ~1933–1938 and artifact settlement; `src/server/navigation.ts` ~882–888 and callers. Replace UUID validation of revision digests with exact SHA-256 validation. Preserve the full digest through origin success, receipt, SQL persistence, selected membership, artifact reads, parent selection, seal, preparation and historical adoption.

## T03 | Regression proof
Nontrivial 64-char digest with nonzero characters throughout; UUID-shaped or truncated refuses. Recording-store fixtures use real D01-compatible revision identities. Exercise actual D01 loopback create/revise/read and corrected conversions. Run Library build/tests and migration registry/history/schema checks. Native PostgreSQL proof NOT RUN (LIB-E1-12).

**Out of scope:** R02–R06, LIB-E1-12, native PostgreSQL/K8s/SeaweedFS, paid inference, production activation.
