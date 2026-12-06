# WVW-10 | Text storage correction (STOR-INV-1)

**State: PLANNED (READY WITH CORRECTIONS, corrections applied, 2026-12-06).** Not commissioned. The independent readiness review found no Critical or High issue after its corrections. Commission requires the owner's answer to OD-W10-1.
- [Group](../README.md). Branch `change/wvw-10-text-storage`, from `implementation/domain-wave-v`.
- **Kind:** implementation.
- **Authority:** owner ratification of STOR-D1, STOR-D2, P-1 and synchronous erasure (2026-12-06, against `baab6829d`). That ratification authorizes planning only. Construction, production migrations and integration each need a separate commission.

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

## Owner decision required at commission

**OD-W10-1 (proposed, not adopted).** It concerns adopting a historical edition whose not-yet-indexed text exceeds 64 MiB (or 500 bodies).

- **Behaviour:** the adoption succeeds, and the edition is searched on demand (explicit `incomplete` beyond the bounds) instead of being indexed eagerly.
- **Reason:** eager indexing runs under the source collection's root lock inside the adopter's transaction, so unbounded indexing would block every editor of that collection. Adopting the head edition, the common case, is unaffected.
- **Trade-off:** P-1's eager search of adopted editions is narrowed for these large historical adoptions only, as a latency change; no capability is removed.
- **Alternative:** background indexing of pending pins. It keeps P-1 exact, but adds a driver and a pending state.
- **Packet state:** T04, T06 and PROOF are written for the proposal. If the owner rejects it, the planner replaces those lines with the alternative before commission; nothing else in the packet changes.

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

- **Tasks:** [TASKS](TASKS.md), T01–T07. T01 and T02 can run in parallel; T03 → T07 run serially.
- **Proof:** [PROOF](PROOF.md).
- **Downstream:** WVW-07/08 consume the T01 codec, and their amendments are owned by the Wave VI design coordinator. WVW-09 owns joint proof, including STOR-Q2 erasure.

**Size exception.** Seven tasks and about 60–90 minutes of active implementation, well above the 5–10 minute band. Splitting it is unsafe: changing the storage relation changes every Collections reader and writer and the migration at once, and a partial join would leave the package unbuildable or reading tables that no longer exist. T01 (the codec) is independent and could be a separate Change, but the owner asked for one coherent Change.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Disposition | Related | Evidence |
| --- | --- | --- | --- |
| Product | unchanged: no player-facing promise changes. Historical-edition search latency is bounded and `incomplete` is explicit (P-1, ratified) | RET E2 search projection | owner ratification |
| Technical | changed: `docs/technical/platform/persistence-and-caching.md` Text Versioning row and its paragraph (codec, no object storage); `docs/technical/platform/verification-programmes.md` OBJ G02–G04 line drops Text Versioning; updated at closure, not before the source lands | STOR-INV-1, LIB/DOM/RET E2 | PROOF G01–G04 |
| Code | changed: `packages/foundation/text-versioning/src/index.ts`, `packages/platform/document-collections/src/db/tables.ts`, `packages/platform/document-collections/src/documents/edit.ts`, and the further Collections search, grep and content files listed in SOURCE-MAP (present on `implementation/domain-wave-v`), plus one new migration under `packages/foundation/db/migrations`; negative: an ill-formed, oversize or corrupt frame is refused; a non-indexed edition never reads indexed rows | [SOURCE-MAP](SOURCE-MAP.md) | [PROOF](PROOF.md) |
| Related | changed: `work/changes/open/wave-v-writer/README.md` register; `work/designs/open/library/STORAGE-INVESTIGATION.md` §9 status at closure | WVW-07/08/09 packets (Wave VI coordinator) | link health |

## Reconciliation ledger (required before Done)

To be completed at closure. Planned rows: Technical (persistence-and-caching, verification-programmes), LIB/RET/DOM E2 status (`planned` → `implemented at source scope`), and STOR-INV-1 §9.
