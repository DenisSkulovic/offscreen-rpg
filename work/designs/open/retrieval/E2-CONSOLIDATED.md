# RET-D01 E2 | Consolidated candidate: Mastra navigation over PostgreSQL-backed search

**Standing:** central design custody under the owner's technology-consolidation commission (2026-12-05).

- **Baseline:** `main` `5917cddfd`. The central map is [TECHNOLOGY-CONSOLIDATION](../../committee/domain-wave-v/TECHNOLOGY-CONSOLIDATION.md).
- **Earlier files remain history and evidence:** E1-EXPLORATION, E1-SEARCH-MECHANICS, E1-SHARED-RECALL and E1-NATIVE-RESULTS. In particular the **46/46 native PostgreSQL** result (8,016 bodies, 55 MiB) is retained evidence.
- **Status (final convergence, owner commission 2026-12-05):** decision rows carry their standing.
  - **Selected:** owner-selected direction.
  - **Selected, qualification-dependent:** needs the named proof or amendment before technical acceptance.
  - **Binding:** already accepted.
  - **Open:** still to decide.

  Ratification candidate: [E2-RATIFICATION-CANDIDATE](../../committee/domain-wave-v/E2-RATIFICATION-CANDIDATE.md). **Owner-ratified 2026-12-05** at bounded scope (E2-RATIFICATION-CANDIDATE §10–§11), after independent defense. Not qualified or constructed; **SQ** rows remain conditional on their named proof.

## 1. Product responsibilities (unchanged)

- **On-demand scoped reads and grep-like navigation.** No automatic body injection (walkthrough README:10).
- **Metadata-only search is insufficient.** Lexical body search is required (`library/DIRECTION.md:45`).
- **Required capabilities:** list, find, keyword and literal search, exact version and range reads, history. No forced top-K RAG (EXPLORATION:7). **No semantic retrieval in this evolution** (PC:5).
- **Hits are derived aids**, never authoritative alone (PC:69,96).
- **Authorization is filtered before any result, snippet or count.** Adopted editions are never filtered by upstream lifecycle (LIB E1 §6).
- **The working overlay masks superseded base documents** (EXPLORATION:69).
- **Scale targets (proposed):** 1k story documents plus 4k reference documents; p95 under 500 ms for a 5k-document search.

## 2. Decisions

| Capability | E2 realization | Evidence |
| --- | --- | --- |
| List and browse | Mastra `list_files` over the LIB edition and working providers | workspace-reuse E1 |
| Exact range read | Mastra `read_file` (offset and limit) over the provider at an exact edition or working revision | E1: 2.6 MB document range-read |
| **Literal and regex search** | **One Offscreen `grep` tool over the direct structured route, `grepEdition`; Mastra's `grep` tool is not bound.** In PostgreSQL, `pg_trgm` GIN on `collection_search_text.text` narrows candidate bodies in indexed editions (other historical editions decode their candidates on demand, STOR-INV-1); lines are extracted in one bounded worker per operation with per-file and total match limits and context lines. The result is structured and says `incomplete` when a bound stopped it. Mastra's `WorkspaceFilesystem.grep()` interface (at the pin) returns only matches, with no channel for an incomplete result, and Mastra's tool catches any provider error and falls back to its own host-side walk with a 60 s budget, so a provider `grep` cannot keep the incomplete-result contract and the edition filesystem has none. | RET-Q1 native comparison of the direct route with Mastra's local grep. Trigram regex acceleration is native PostgreSQL. |
| **Keyword (ranked lexical) search** | One Offscreen tool, `search_documents` (`simple` tsvector GIN, `ts_rank`). Results give document id, path, version and line. | RET 46/46 native (E1-NATIVE-RESULTS) |
| Metadata search | Same tool, `mode: 'metadata'` (path, title, labels) | RET E1 |
| History | One Offscreen tool, `document_history(path)`: versions of the server `document_id` at authorized editions. A historical read mounts that edition read-only, or reads it by version. | LIB intervals |
| Mastra BM25 (`search` tool, `bm25: true`) | **Not adopted** | Mislabelled ranges (E1) and stale index after delete or rename (FINDINGS §2) |
| Search projection | **Selected ([STOR-INV-1](../library/STORAGE-INVESTIGATION.md) P-1, owner-ratified 2026-12-06).** Eager chunked tsvector rows and a trigram index on the **indexed text** only: digests of open versions and of adopted editions; an adoption with more than 64 MiB or 500 bodies of unindexed text is recorded `on-demand` (OD-W10-1, owner-approved 2026-12-06). Other historical editions are searched on demand by decoding, within the existing 64 MiB scan bounds, the selected 5 s aggregate grep deadline and the 10 s ranked-search budget, with the explicit `incomplete` result beyond them. Replaces the constructed per-body index, which measured 2.8–4.8× the logical bytes. Construction: implemented at source scope by WVW-10 on `implementation/domain-wave-v` (2026-12-06). | Production search systems index current or head content (GitHub code search, Zoekt, CirrusSearch). |
| Overlay masking | SQL: working-set rows `UNION` base-edition intervals `WHERE NOT EXISTS` a working row for the same `document_id` (including tombstones) | Ordinary query |

**Placement:** `@offscreen/document-collections/src/search/`: the queries and the grep route. Story Play binds the tools. **No retrieval package.**

## 2a. Historical memory facade replaced (owner decision 2026-12-05; [product](../../../../docs/product/storyteller/memory-and-continuity.md#selected-retrieval-routes))

| Historical mechanism | E2 realization |
| --- | --- |
| `ask_memory` | `grep`, `search_documents`, ordinary investigation, optional `research` |
| `read_memory` | `read_file` with bounded ranges |
| Returned memory handles | Exact scoped document references (path at an exact edition or working revision; the server keeps `document_id` and version) |
| Memory synthesis | Optional bounded research (Delegation E2) |
| Active-scene attachment | Documents at hand (CAM E2 §2) |

**Rules:**

- No duplicate memory facade or memory package.
- **Lexical retrieval is not claimed to be semantic retrieval.** Paraphrased callbacks rely on lexical search plus investigation until a hybrid or semantic route is qualified.
- Conceptual, semantic and hybrid retrieval stay at their existing future horizon, behind the same provenance, scope and budget rules.

## 3. Locator contract

Model-facing locators are Mastra's `path:line:col` at an exact edition or working revision. The server keeps the exact `document_id` and `version_id` for every hit.

The recovered UTF-16 range contract (RF:102) is kept **only where a consumer needs byte-exact citations**, such as publication evidence. It is computed server-side from line and column at the exact version. This is decision RET-E2-D1.

## 4. Removed proposed machinery

- **Separate RET tool set:** `list_documents` and `read_document` are replaced by Mastra `list_files` and `read_file`. Literal mode is the one `grep` tool.
- **Per-version index rows:** replaced by one per body.
- **Any retrieval package.**

## 5. Remaining decisions and qualification

| ID | Item |
| --- | --- |
| RET-E2-D1 | **Selected:** ordinary `path:line:column` as the writer-facing locator. **Coordinate convention**, as in Mastra at the pin:<ul><li>`line` is 1-based.</li><li>`column` is 1-based and counted in **UTF-16 code units** (JS string index + 1). `grepEdition` returns a 0-based UTF-16 `column`.</li><li>`read_file` offset and limit count **lines**.</li><li>None of these are UTF-8 byte offsets.</li></ul>Grep must report positions in UTF-16 (astral characters count as 2). The server keeps the exact `document_id` and version. UTF-16 ranges for byte-exact citation consumers stay server-side. Lexical search is the current baseline; semantic, conceptual and hybrid retrieval stay at their future horizon. |
| RET-E2-Q1 | `grepEdition` on PostgreSQL: regex correctness and **identical line and UTF-16 column** vs Mastra's local grep on the same corpus, including astral characters; bounds; overlay masking; authorization before counts; p95 at 5k documents. NOT RUN. |
| RET-E2-Q2 | Trigram index size and write cost on large bodies (2.6 MB) |
| RET-E2-Q3 | Re-run the existing 46/46 lexical suite against the per-body projection |
