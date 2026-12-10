# Change: simplify Story Play content reads and existing-digest writes (SP-CONT-01)

**State:** Done (2026-12-10). Independent built-result review of `4893b93eaeffa451a915b1ce30b67cf7331c38eb` (baseline `edc476c39`, observed main `a9e0b20a7`): **ACCEPT**, no Critical or High. Shared reconstruction keeps strict and tolerant semantics, digest verification, corruption refusal and bounded reads; reuse keeps tombstone refusal, lock order, concurrent absent-target insertion and class promotion; both private extractions accepted; suppression changes are reductions only. The reviewer inspected source and tests and did not execute them. Closure corrections applied: test footprint, assignment authority, retained limitation. Squash-joined to `main` at `9a072c08c` ([archive ledger](../../README.md)).
**Kind:** `implementation` (simplification; requirements unchanged).
**Approval and owner:** owner-authorized assignment given by the owner in the Claude Code session, 2026-12-10, from a brief prepared with the ChatGPT coordinator (which reviewed, not commissioned); compact direct route. Join directed by the owner with the accepted review.
**Planner admission:** compact direct work; this file alone carries impact and reconciliation.

> **Governing requirements (unchanged):** [Story Play requirements](../../../../../../packages/domain/story-play/REQUIREMENTS.md): Erasure; Invariants (privacy and custody, history and evidence retention, concurrency and durability). [Text Versioning contract](../../../../../../packages/foundation/text-versioning/CONTRACT.md). Retained STOR-INV-1 storage policy.
> **Scope/permission:** `packages/domain/story-play/src/content/read.ts`, `src/content/write.ts`, `test/integration/content.integration.ts`, this record and its session entry. No schema, contract, abstraction, dependency, quality-gate or live change. `referenceContent`, erasure reconstruction, preparation and settlement unchanged.

## Outcome

A. **Tolerant read without exception-driven rereads.** Census at `edc476c39`: `readUnerasedTexts` has two tracked consumers, `writing/compose-mission.ts` (active drafts) and `writing/retrieval/grep.ts` (`matchContent`); no package export. It is retained. Today it runs the strict batch and, on the first erased target, rereads every digest individually (one recursive statement and decode per digest). Target: one private grouped reconstruction (one recursive statement per nonempty batch, each live target decoded once). The strict wrapper throws `ContentErasedError` for an erased target; the tolerant wrapper omits only an erased target. Missing row, missing/erased base, malformed chain, digest mismatch and `CodecBusyError` still fail. Deduplication, empty input, the 33-row bound and ordering are unchanged.

B. **Existing-digest reuse returns early.** In `putContent`, after the lock and the erased-target refusal, an existing target that needs no class upgrade (`requested optional` or `stored authoritative`) returns its digest. This skips the dependent count, frame selection, fallback encoding, the `INSERT … ON CONFLICT` and the promotion query. Optional-to-authoritative promotion, lock order, concurrent absent-target insert handling, exact bytes and tombstone refusal are unchanged. The authoritative-class invariant already forbids an authoritative row on an optional base; no repair or validation is added to the reuse path.

## Design (as built)

- `read.ts`: `chainRows` runs the unchanged recursive statement (same 33-row bound, `order by target, lvl desc`) and returns each requested digest's chain grouped by target. `chainFrames` validates one live chain (length, full-frame root, no erased or missing base) and returns its frames. The private `reconstruct(…, 'throw' | 'omit')` deduplicates, returns an empty map for empty input, fails missing rows as `CorruptContentError`, treats an erased target according to the mode, and decodes each live target once. `readContentTexts` and `readUnerasedTexts` are one-line wrappers.
- `write.ts`: `putContent` returns the existing digest straight after the erased-target refusal when `target exists && (rowClass === 'optional' || target.class === 'authoritative')`. Otherwise it continues as before. The frame choice moved unchanged into the private `placement`, which returns the stored frame and chain columns for the insert. The insert, `ON CONFLICT` upgrade-only clause and `reencodeIfOptionalBase` are unchanged.

**Removed machinery:** the exception-driven fallback in `readUnerasedTexts` (a catch on `ContentErasedError`, then one recursive statement and decode per distinct digest); the unused `target`/`level` fields of `ChainRow`; the separate regrouping loop; on reuse, the dependent count, frame selection, fallback encoding, insert and promotion query. Fixed debt pruned from `eslint-suppressions.json`: `read.ts` (2 non-null assertions, complexity, 2 max-depth) and `write.ts` (complexity, max-lines-per-function in `putContent`).

**Footprint (production):** `read.ts` 142 → 140 lines; `write.ts` 281 → 298 lines (the reuse branch and the extracted `placement`); +116 −2 in `content.integration.ts` (base-to-candidate).

## Results

Built on `main` `edc476c39`, in worktree `offscreen-rpg-sp-cont-01`, against a disposable `postgres:18.7-trixie` container (`DB_TEST_ADMIN_URL` set to it):

- Workspace closure `turbo run build --filter=@offscreen/story-play...`: PASS (10 tasks; 9 served from Turbo's content-hash cache). Story Play rebuilt after the final edit.
- `node --test --test-concurrency=1 build/test/integration/content.integration.js build/test/integration/erasure.integration.js`: **24/24 PASS**, including the new reuse witness (authoritative→authoritative, optional on authoritative, optional on optional; zero inserts, one `execute`, identical row) and the tolerant-read witness (mixed live/erased with duplicates, all erased, empty, missing target, corrupt live target beside an erased sibling, one statement per nonempty batch, strict read still throws `ContentErasedError`). The promotion, tombstone, corruption, CodecBusy and erasure tests are unchanged and pass.
- Counter-proof: the two new tests against the `edc476c39` `read.ts`/`write.ts` FAIL (2 of 11), as expected.
- Story Play `typecheck`: PASS. `pnpm check:structure`: PASS after `--prune`. `git diff --check`: PASS.
- Temporal/gameplay qualification: NOT RUN (out of scope).

## Remaining obligations

- SPG-01 (uncommissioned) must consume this content baseline when constructed; its financial mechanisms are not touched here.
- Retained limitation (accepted at review): the reuse path relies on the authoritative-class invariant: an authoritative row that wrongly deltas on an optional base (corruption outside this path) is no longer re-encoded by an incidental authoritative rewrite. `referenceContent` still checks it.
