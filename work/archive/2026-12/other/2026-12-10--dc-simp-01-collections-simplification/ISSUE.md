# Change: Document Collections simplification and integrity (DC-SIMP-01)

**State:** Done at source scope (2026-12-10). Final focused confirmation of `25af2cad570c161b5e016f07a912288b000a137e` (main `9532c7434`): **ACCEPT**, no Critical or High in the commissioned scope. Squash-joined to `main` at `c70fd3c7d` ([archive ledger](../../README.md)).
**Kind:** `implementation` (correction and simplification). T01 and H02 realize existing mutation requirements; the README wording was clarified in place, not changed.
**Approval and owner:** owner-commissioned compact direct Change, 2026-12-10, executor Claude Code. Baseline `6aa96e450`; branch `change/dc-simp-01-collections-simplification-r1` (the reviewed `952b6f09e` stays on `change/dc-simp-01-collections-simplification`), rebased on `main` `9532c7434`, and for the join on `57ca5759e` (MON-CMD-01 only; no overlap). Join directed by the owner with the accepted confirmation.
**Planner admission:** compact direct work; this file carries impact and reconciliation.

> **Governing requirements:** [Document Collections requirements](../../../../../packages/platform/document-collections/README.md#requirements) (ordinary edit, no-op, managed publication, retrieval, bounds, incomplete retrieval, snapshots). LIB E1 §4 (exact base). [RET E2](../2026-12-10--domain-capabilities/retrieval/E2-CONSOLIDATED.md) RET-E2-D1/Q1. STOR-INV-1 §7.1 bounds. [Story Play requirements](../../../../../packages/domain/story-play/REQUIREMENTS.md) (inspection, privacy, settlement). [Data stack](../../../../../.agents/rules/stack-data.md) ownership rule (B).
> **Scope:** `packages/platform/document-collections`, the Story Play retrieval and publication-changes paths and their tests, the Stories integration test fixture, the RET, collaborative-access and workspace E2 documents (grep wording), `eslint-suppressions.json` (prune only). No table, migration, persisted representation, receipt digest, storage or indexing policy, latency objective, dependency or quality-control change.

## Requirement dispositions

| Requirement                          | Disposition                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exact base (LIB E1 §4)               | Realization gap closed. A fresh batch without a base is `invalid-input` with no effect, unless it is one update, rename or remove of one existing document. A single create, a restore and a collection title change need the base (review 01 accepted this reading). Batches committed earlier replay; a changed input still conflicts. README states the rule. |
| No-op                                | Clarified in place (H02): a batch is a no-op only when every change is unchanged _and_ the requested title equals the current one. A title change commits an edition with no document version or content row.                                                                                                                                                    |
| Grep route (RET-E2-D1/Q1)            | Selection updated in place: the direct `grepEdition` route is the only grep; the filesystem view has no `grep`. Dialect, narrowing, matching and scan limits unchanged.                                                                                                                                                                                          |
| Ranking bounds (STOR-INV-1 §7.1)     | Unchanged bounds (500 bodies, 64 MiB, per-body, deadline); the prefix is now chosen from stored sizes before decoding. Missing or corrupt content fails closed.                                                                                                                                                                                                  |
| Persistence ownership (stack-data B) | Publication delta and pinned metadata read through Collections operations. Remaining foreign reads recorded (M04).                                                                                                                                                                                                                                               |
| Working metadata integrity           | H01: a recorded base must resolve to that document's exact version at the set's base edition (the lookup is keyed by document and carries the resolved version, so no file borrows another's resolution), or the read fails (`failed`/`corrupt`); a new document derives its title.                                                                              |

## Mechanisms

- **Added:** `readEditionChanges`, `readVersionMetadata` (exact document/version pairs), `rankingPrefix`; grep split into `grep.ts` (contract, entry), `grep-pages.ts` (PostgreSQL pages, on-demand decoding), `grep-scan.ts` (page loop).
- **Modified:** `commitEdit` (base rule; title resolved before the no-op decision); `rankWorkingBodies` returns the line; on-demand search and Story Play working ranking decode only the prefix; Story Play `readPublicationChanges` (one batched role lookup) and `matchLiveMetadata` (pinned pairs, integrity refusal); `isPgNarrowable` moved into `dialect.ts`; stale astral comment corrected.
- **Removed:** `editionFilesystem.grep`, `grepLimits`, `GrepIncompleteError`, `GrepLimits`, the synchronous unbounded matcher fallback, `GREP_DEADLINE_MS` export; root exports `chunkBounds`, `chunkTexts`, `CHUNK_MAX_CP`, `prepareBody`, `ChunkBound`, `PreparedBody`, `localizeLine`, `MAX_WORKING_TOTAL_BYTES`, `extractLines`, `MAX_WINDOW_UNITS`, `IncompleteReason`; Story Play's chunk rebuilding and line localization; Story Play's raw delta and base-version joins.
- **Retained:** `getCurrentEdition`, `editDocument`, `searchDocuments` and the management operations (intended capabilities); the read-only filesystem view (`read`, `list`, `stat`); signature types of public operations.

**Footprint (accepted `25af2cad5`):** Collections `src` 6,700 → 6,855 lines; root exports 78 (41 values, 37 types) → 70 (35, 35). Story Play `publication-changes.ts` 363 → 341, `retrieval/search.ts` 537 → 592.

## Results (corrected candidate, disposable `postgres:18.7-trixie`)

- Collections unit **184/184**. Collections native **135/137**: 1 skip (RET-Q1/Q3 performance, 5,000 documents) and 1 inherited failure, below. A first full run lost the storage suite to an OOM kill of the test container (tmpfs inside a 1 GB limit); the storage suite was rerun on a 3 GB container: 6/7 with the same inherited failure.
- Inherited, unchanged from baseline: `storage.integration.ts` **"STOR-Q3: a flipped base byte fails that version and its dependents; other chains still read"** FAILS: `readDocument` returns `{"kind":"not-available"}` where the case expects `CorruptContentError`. Requirement: corrupt content fails closed (Collections invariants). Disposition: open defect for the Collections exact-read path; the assertion is not weakened and the case is not counted as passing.
- New H01/H02 proof passes: exact pairs (moved/pinned, wrong document, other edition, other collection, missing version, no disclosure); native refusal of each invalid association for three queries, a settled read recorded `failed` with nothing served, and recovery when restored; a unit refusal for wrong and missing pins; title change commits with no version or content row, replay returns the original outcome, the same title is a no-op, a stale base conflicts. Managed checkpoint cases pass.
- Story Play unit **418/418**; native grep, search-overlay, publication-changes, corrections, concurrency, file-reads and content **66/66**.
- Nondeterministic case (not caused here; content code untouched): on the rebased tree at `952b6f09e`, `content.integration.ts` **"an 8 MiB document with small edits stays inside the chain policy and reads back exactly"** FAILED once (`delta 71404 bytes` against the 64 KiB bound). It passed 2/2 alone, 11/11 in its suite, and in every later run. Its body comes from `randomBytes`, so the first failure stands as evidence of a flaky bound on `main`.
- `pnpm check:structure` PASS against `9532c7434` (suppressions only pruned). Typecheck PASS: Stories (src and tests), API, web (`next typegen && tsc --noEmit`, covering the e2e seed), Story Play.
- NOT RUN: STOR-Q1/Q4 and real-agent or gameplay qualification.

## Review 01 (independent, of `952b6f09e`): CORRECTIONS REQUIRED

T02 accepted; T03 substantially accepted; single-create base rule accepted. H01 (exact metadata association) and H02 (title and no-op) corrected as above; the corrupted-association test now expects refusal. Recorded for later scope:

- **M01** grep page fetch and decode can exceed the remaining scan-byte budget by up to one page: Collections ([README](../../../../../packages/platform/document-collections/README.md#known-limitations-and-deferred-proof)).
- **M02** Story Play working-content grep accumulates decoded bodies: Story Play retrieval (`writing/retrieval/grep.ts`, `matchContent`).
- **M03** the publication delta is translated from `EditionChange` into Story Play's `DeltaRow` shape before page building: Story Play inspection.
- **M04** remaining foreign persistence reads (Story Play workspace, references, attempts, context; Stories `configuration/references.ts`): each owner, listed in the Collections README.

## Focused confirmation 02 (of `e29dd73d8`): H02 resolved; H01 residual High

`readVersionMetadata` filtered by exact pair but returned a map keyed by version id, so a working file recording another live file's valid version read that file's metadata. Corrected: the map is keyed by document id and carries the version it resolved; Story Play accepts a base only when that document's entry carries the recorded version. Same batched query and snapshot. Proof: a valid and an invalid pair sharing one version id resolve only the valid pair, the invalid pair alone resolves nothing (native); with `lore/other.md` live and validly pinned, a file recording its version refuses the whole metadata read for three queries (native); a unit case where another live file owns the version is refused. Collections unit 184/184, `collections.integration` 23/23; Story Play unit 418/418, `search-overlay` and `grep-native` 25/25; Collections and Story Play typechecks and `check:structure` pass. The inherited STOR-Q3 failure, the flaky content record and NOT RUN qualification above are unchanged; no full qualification was repeated.

## Final focused confirmation (of `25af2cad5`): ACCEPT

H01 resolved: the document-keyed lookup keeps the resolved version, and Story Play checks both identities before accepting metadata; the overlapping valid and invalid association is covered by discriminating unit and native proof. H02 and all earlier dispositions stand. No Critical or High findings remain within the commissioned scope.

## Join

Squash join to `main` at `c70fd3c7d` from candidate tree `25af2cad5` rebased on `57ca5759e`. Merged tree: target `check:structure` PASS; Collections and Story Play typecheck and unit PASS; `collections.integration`, Story Play `search-overlay` and `grep-native` native PASS.

Join receipt (merged tree, disposable `postgres:18.7-trixie`): Collections unit 184/184, `collections.integration` 23/23; Story Play unit 418/418, `search-overlay` + `grep-native` + `inspection-publication-changes` 35/35; Collections and Story Play typechecks PASS. The Stories, API and web typechecks were last run on `e29dd73d8`; the only later source change is the `readVersionMetadata` return shape, whose sole consumer is Story Play.

## Remaining obligations

None for this Change. Open elsewhere: M01–M04 with their owners, the inherited STOR-Q3 defect, and STOR-Q1/Q4 and real-agent or gameplay qualification (NOT RUN).
