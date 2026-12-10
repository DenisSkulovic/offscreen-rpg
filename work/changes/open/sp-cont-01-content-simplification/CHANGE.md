# Change: simplify Story Play content reads and existing-digest writes (SP-CONT-01)

**State:** In construction (2026-12-10).
**Kind:** `implementation` (simplification; requirements unchanged).
**Approval and owner:** commissioned by the ChatGPT coordinator, 2026-12-10; compact direct route.
**Planner admission:** compact direct work; this file alone carries impact and reconciliation.

> **Governing requirements (unchanged):** [Story Play requirements](../../../../packages/domain/story-play/REQUIREMENTS.md): Erasure; Invariants (privacy and custody, history and evidence retention, concurrency and durability). [Text Versioning contract](../../../../packages/foundation/text-versioning/CONTRACT.md). Retained STOR-INV-1 storage policy.
> **Scope/permission:** `packages/domain/story-play/src/content/read.ts`, `src/content/write.ts`, `test/integration/content.integration.ts`, this record and its session entry. No schema, contract, abstraction, dependency, quality-gate or live change. `referenceContent`, erasure reconstruction, preparation and settlement unchanged.

## Outcome

A. **Tolerant read without exception-driven rereads.** Census at `edc476c39`: `readUnerasedTexts` has two tracked consumers, `writing/compose-mission.ts` (active drafts) and `writing/retrieval/grep.ts` (`matchContent`); no package export. It is retained. Today it runs the strict batch and, on the first erased target, rereads every digest individually (one recursive statement and decode per digest). Target: one private grouped reconstruction (one recursive statement per nonempty batch, each live target decoded once). The strict wrapper throws `ContentErasedError` for an erased target; the tolerant wrapper omits only an erased target. Missing row, missing/erased base, malformed chain, digest mismatch and `CodecBusyError` still fail. Deduplication, empty input, the 33-row bound and ordering are unchanged.

B. **Existing-digest reuse returns early.** In `putContent`, after the lock and the erased-target refusal, an existing target that needs no class upgrade (`requested optional` or `stored authoritative`) returns its digest. This skips the dependent count, frame selection, fallback encoding, the `INSERT … ON CONFLICT` and the promotion query. Optional-to-authoritative promotion, lock order, concurrent absent-target insert handling, exact bytes and tombstone refusal are unchanged. The authoritative-class invariant already forbids an authoritative row on an optional base; no repair or validation is added to the reuse path.

## Proof plan

Focused native integration (`content.integration.js`, `erasure.integration.js`) on the disposable PostgreSQL fixture; Story Play typecheck; `pnpm check:structure`; `git diff --check`. Temporal/gameplay qualification campaign: not in scope.

## Results

Pending.

## Remaining obligations

SPG-01 (uncommissioned) must consume this content baseline when constructed; its financial mechanisms are not touched here.
