# WVW-02 | Search, history and provider grep

**State: PLANNED. Not commissioned and not reviewed.** [Group](../README.md). Branch `change/wvw-02-search-history`. Depends on WVW-01.

**Outcome.** In `@offscreen/document-collections/src/search/`:

- **`searchDocuments(db, scope, {query, mode, limit})`:**
  - `simple` regconfig, `websearch_to_tsquery`, `ts_rank`;
  - a deterministic tie-break on `(document_id, version_id)`;
  - `mode: 'metadata'` over path, title and labels;
  - results `{document_id, version_id, path, line}`.
- **`documentHistory(db, scope, documentId)`:** versions at authorized editions.
- **`grep()` on `editionFilesystem`:**
  - a `pg_trgm` candidate narrowing;
  - exact line matching in JavaScript, using a shared exported `extractLines(body, regex, bounds)` with Mastra's `maxCountPerFile`, `maxTotalMatches` and `contextLines`.
- **Masking.** Every function accepts `maskedDocumentIds`, so the Story Play overlay (WVW-07) can exclude base documents that have working rows. Story Play searches its own working rows and merges the results (RET E2 "Overlay masking", realized across the owner boundary).

**Placement refinement (for reviewer confirmation).** RET E2 places "the two tool bindings" in Collections. This Change exports plain functions, and Story Play binds them with `bindLocalTool` (WVW-08). Collections therefore gains no `@offscreen/agents` dependency, which would otherwise be a platform→ai edge.

**Grep dialect.**

- PostgreSQL ARE and JavaScript regex differ.
- The provider accepts a conservative subset:
  - literals;
  - `.`, `*`, `+`, `?`, `{m,n}`;
  - `[...]` without class escapes;
  - `^`, `$`, `|`, `()`;
  - case-insensitivity.
- Any other pattern throws Mastra `UnsupportedGrepPatternError` (recoverable).
- PostgreSQL only narrows candidates. JavaScript decides the matches, so a narrowing that is too wide costs time but never misses a match. The subset ensures it is never too narrow.
- RET-Q1 proves equivalence. **SQ:** if the proof fails, the subset shrinks; nothing is widened silently.

**Authority.** [RET E2](../../../../designs/open/retrieval/E2-CONSOLIDATED.md) §2–§3. RET E1-NATIVE-RESULTS:35–37 on bounds and ranking. RET-E2-D1 sets the UTF-16 columns.

**Safety.** Authorization scope is resolved before the query. Ranking, counts and limits apply only after scope filtering. Statement timeouts and page maximums apply; over a bound, the result is an explicit `incomplete`, never a silent miss.


## R1 corrections

These bind over any conflicting text above; the contracts are in the [group README](../README.md#review-corrections-r1-independent-audit-of-6bec7e47f-2026-12-05).

- **R1-7:**
  - newline-sensitive superset narrowing;
  - the single result order (`grep`: path `C`, then line; ranked search: rank, then path `C`, then `document_id`);
  - export the rank expression so Story Play ranks working rows identically;
  - `limit` after the merge; `incomplete` on truncation.
  - RET-Q1 adds `^`/`$` matches on lines other than the first.
- **OD-4 (R2):**
  - ranked search scans in-scope NULL-vector bodies by bounded direct matching (at most 8 bodies and 32 MiB per call), returning **only** matching documents, after indexed results;
  - unscanned bodies are listed in `incomplete`;
  - the native gate measures p95 latency and recall on 8 MiB fixtures. If it fails, **stop and report**; the custodian switches to chunked rows in `document_search_body`.
  - Contract: group README, OD-4.
- **R1-10:** every function runs the caller's `authorize(tx)` first.

[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
