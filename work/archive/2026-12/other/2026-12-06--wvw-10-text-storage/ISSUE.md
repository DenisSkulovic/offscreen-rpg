# WVW-10 | Text storage correction (STOR-INV-1)

**State: DONE at source scope (2026-12-06).** Joined on `implementation/domain-wave-v` from `change/wvw-10-text-storage` (reviewed candidate `97a375efd`), with owner join authorization. Receipt in [PROOF](VERIFICATION.md#construction-receipt-2026-12-06). Commissioned 2026-12-06 with OD-W10-1; no paid inference, production migrations, deployment or integration into main. Remaining joint obligations, transferred to [STOR-INV-1 §10](../../../../designs/open/library/STORAGE-INVESTIGATION.md#10-decisions-and-remaining-evidence) and not passed: G03/STOR-Q1 and G04/STOR-Q4 (acceptance lead), STOR-Q2 (WVW-07/09), STOR-Q5 (retained).
- [Group](../../../../changes/open/wave-v-writer/README.md). Branch `change/wvw-10-text-storage`, from `implementation/domain-wave-v`.
- **Kind:** implementation.
- **Authority:** owner ratification of STOR-D1, STOR-D2, P-1 and synchronous erasure (2026-12-06, against `baab6829d`); owner construction commission and OD-W10-1 approval (2026-12-06, against `4c9a4235d`).

**Outcome.** Collections stores document history as collection-scoped, write-once zstd delta chains instead of global full bodies, and indexes only current and adopted text. `@offscreen/text-versioning` becomes the shared pure codec, which WVW-07/08 consume for Story Play. Every Collections operation keeps its meaning, receipts, authorization and atomicity.

**Measurable postconditions:**
- **Storage:** the per-representation storage test (the seeded edit-trace fixture) stores a 1,000-revision notes history at ≥ 20× below logical bytes, against ≤ 1.6× for full bodies. This test replaces LIB-Q3.
- **Search:** every existing search, grep, read and history test passes unchanged in meaning.
- **On-demand search:** a historical non-adopted edition is found by `grep` and ranked search through on-demand decoding. Past the bound it returns `incomplete`, never a silent miss.

## Authority and baseline

- **Design:** [STOR-INV-1](../../../../designs/open/library/STORAGE-INVESTIGATION.md) §7.1–§7.2 and §8; [LIB E2](../../../../designs/open/library/E2-CONSOLIDATED.md) LIB-E2-D2; [RET E2](../../../../designs/open/retrieval/E2-CONSOLIDATED.md) "Search projection"; [DOM E2](../../../../designs/open/game-domain-decomposition/E2-CONSOLIDATED.md) DOM-E2-D3.
- **Baseline:** `implementation/domain-wave-v` at `26a3e2d2f`. It contains WVW-01, 02, 03, 04, 05, 06 and R01, and migrations 0000–0004. See [SOURCE-MAP](SOURCE-MAP.md).
- **Integration:** `implementation/domain-wave-v`, never main.

## Scope

- **Text Versioning** (`packages/foundation/text-versioning/**`) is renewed as the codec, chain policy and decode admission.
  - Retired: object storage, `TextRevisionRef`, COPY/ADD, the 512 KiB cap, and their tests.
- **Collections** (`packages/platform/document-collections/**`) gets:
  - the content store and the indexed-text projection;
  - the edit, managed and adoption write paths;
  - reads, history, the edition filesystem, ranked search and grep.
- **Migration stream:** one generated migration (the next free number at generation; expected `0005`). It creates the new relations, backfills existing bodies as `raw` rows, repoints the version FK, and retires `document_body` and `document_search_chunk`. Migrations 0000–0004 are not edited.
- **Excluded:**
  - Story Play (WVW-07/08 own `story_play_content`, the content scope lock and erasure).
  - Collections erasure. None exists today, so there is no `erased_at` column here. A future lawful-erasure Change adds the STOR-INV-1 §7.1 procedure.
  - `copyCollection`, which is not constructed.
  - `foundation/object-storage`, which is kept for media.
  - Any production database, deployment or paid call.

## Owner decision OD-W10-1 (approved 2026-12-06)

An adopted historical edition whose not-yet-indexed text exceeds 64 MiB or 500 bodies is adopted immediately, recorded `on-demand`, and searched on demand within the explicit bounds (`incomplete` beyond them). Eager indexing would otherwise run under the source collection's root lock inside the adopter's transaction. Complete historical content and authorization guarantees are preserved. No background indexing subsystem is built. Adopting the head edition is unaffected.

## Preserve

The same edition and interval semantics hold, as do version CAS, root `FOR UPDATE` serialization, receipts and replay. Also preserved:
- managed prepare/commit atomicity;
- frozen adoption;
- grants resolved before any read, and masking;
- the 8 MiB body ceiling and UTF-16 range reads;
- passage-level FTS semantics (OD-5);
- the grep dialect and its deterministic progression;
- the existing `incomplete` channels.

## Route

- **Tasks:** [TASKS](SUBTASKS.md), T01–T07. T01 and T02 can run in parallel; T03 → T07 run serially.
- **Proof:** [PROOF](VERIFICATION.md).
- **Downstream:** WVW-07/08 consume the T01 codec, and their amendments are owned by the Wave VI design coordinator. WVW-09 owns joint proof, including STOR-Q2 erasure.

**Size exception.** Seven tasks and about 60–90 minutes of active implementation, well above the 5–10 minute band. Splitting it is unsafe: changing the storage relation changes every Collections reader and writer and the migration at once, and a partial join would leave the package unbuildable or reading tables that no longer exist. T01 (the codec) is independent and could be a separate Change, but the owner asked for one coherent Change.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Disposition | Related | Evidence |
| --- | --- | --- | --- |
| Product | unchanged: no player-facing promise changes. Historical-edition search latency is bounded and `incomplete` is explicit (P-1, ratified) | RET E2 search projection | owner ratification |
| Technical | changed: `docs/technical/platform/persistence-and-caching.md` Text Versioning row and its paragraph (codec, no object storage); `docs/technical/platform/verification-programmes.md` OBJ G02–G04 line drops Text Versioning; updated at closure, not before the source lands | STOR-INV-1, LIB/DOM/RET E2 | PROOF G01–G04 |
| Code | changed: `packages/foundation/text-versioning/src/index.ts`, `packages/platform/document-collections/src/db/tables.ts`, `packages/platform/document-collections/src/documents/edit.ts`, and the further Collections search, grep and content files listed in SOURCE-MAP (present on `implementation/domain-wave-v`), plus one new migration under `packages/foundation/db/migrations`; negative: an ill-formed, oversize or corrupt frame is refused; a non-indexed edition never reads indexed rows | [SOURCE-MAP](SOURCE-MAP.md) | [PROOF](VERIFICATION.md) |
| Related | changed: `work/changes/open/wave-v-writer/README.md` register; `work/designs/open/library/STORAGE-INVESTIGATION.md` §9 status at closure | WVW-07/08/09 packets (Wave VI coordinator) | link health |

## Reconciliation ledger

| Plane | Owner | Reconciled |
| --- | --- | --- |
| Technical | `docs/technical/platform/persistence-and-caching.md` (Text Versioning row and paragraph) | Codec, no object storage; consumers own content tables |
| Technical | `docs/technical/platform/verification-programmes.md` (OBJ G02–G04) | Text Versioning removed from the object-storage proof |
| Design | LIB E2 (Document bodies, LIB-E2-D2, LIB-E2-Q3), RET E2 (Search projection), DOM E2 (text-versioning row) | Implemented at source scope; measured storage recorded |
| Design | STOR-INV-1 status, containment, §9, §10 proof owners | Realized at source scope; storage hold released; open proof transferred |
| Code | `packages/platform/document-collections/README.md`, `packages/foundation/text-versioning/{README,CONTRACT}.md` | Current state; deferred review findings with owners |
| Related | `work/changes/open/wave-v-writer/README.md` register | WVW-10 row and status |
