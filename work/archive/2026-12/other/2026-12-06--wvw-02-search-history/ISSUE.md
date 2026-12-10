# WVW-02 | Search, history and provider grep

**State: DONE at source scope 2026-12-06 (owner commission).** Source on `change/wvw-02-search-history` (91cd16bcb, 9ede6edf7, b30e9cd4e, d182685c0, d0a6c6526, fcf47328f). Unit 137/0; native Document Collections 111 pass, 1 perf test skipped by default; `RET_PERF=1` 112/112 on a disposable PostgreSQL 18.7. Applied clarifications: metadata search covers path, title and labels; uppercase and lowercase UUID masks are normalized and masking precedes ranking, limits and exposure in search, grep and history. **Recorded incompatibility:** Mastra 1.82.0's `WorkspaceFilesystem.grep?()` returns only `FilesystemGrepResult[]` and its workspace grep tool (`workspace-iIUnzVkl.js`, `createGrepTool`) catches any error from a native `grep` and runs its own host-side walk over our provider's `readdir`/`readFile`, limited by a 60 s `HOST_WALK_BUDGET_MS`, a 1,000-match cap and the call's abort signal, and reporting a partial walk only as summary text. The explicit `incomplete` result therefore cannot reach the model through the native interface, and a bounded provider failure becomes a slower, differently bounded search. The supported per-tool `hooks.beforeToolCall` (`{proceed: false, output}`) can short-circuit the Mastra tool without a fork; adopting it awaits the RET/WSP/FND tool-surface decision. The package-level `grepEdition()` returns `{results, incomplete}`; the Mastra-facing `grep` throws `GrepIncompleteError` rather than a silent prefix, and no protocol was invented. The grep dialect shrank (quantified groups containing `*`, `+`, `{m,}` or `|` are refused, as are patterns with NUL). This removes the classic exponential shapes only: it does not establish bounded JavaScript matching time, and the 64 MiB scan bound and per-statement timeout do not interrupt a running `RegExp.exec`, so execution safety of accepted patterns remains an open finding; patterns with `.`, `[^`, astral or non-ASCII case-insensitive text skip PostgreSQL narrowing and scan the scope (never narrower than JavaScript). [Group](../../../../open/domain-capabilities/implementation/EPIC.md). Branch `change/wvw-02-search-history`. Depends on WVW-01.

**Outcome.** In `@offscreen/document-collections/src/search/`:

- **`searchDocuments(db, scope, {query, mode, limit, authorize})`** (OD-4, chunked alternative selected in R3):
  - **Query semantics.** PostgreSQL's own `websearch_to_tsquery('simple', $q)` (AND, `OR`, `"phrase"`, `-term`), evaluated **per chunk** in `document_search_chunk`. Offscreen implements no query interpreter.
  - **Matching: passage level (owner approval pending, OD-5).** A document matches when at least one of its chunks matches the whole query. For a body larger than one chunk (4,096 code points), this differs from document-level matching:
    - `dragon castle` matches only when both terms occur in one chunk;
    - `dragon -castle` matches a chunk containing `dragon` without `castle`, even when another chunk contains `castle`;
    - a phrase spanning a chunk boundary is not matched.

    `OR` and single terms are unaffected. `grep` over full bodies is unaffected and exact.
  - **Ranking:**
    - document score is `max(ts_rank)` over its matching chunks;
    - order is score descending, then path (`COLLATE "C"`), then `document_id`;
    - `limit` is 100 or less, with a keyset cursor over that order.
  - **`line`.** Found by localizing the first positive query term with `extractLines` inside the best chunk. If it is not found there, `line` is null (a document lead).
  - `mode: 'metadata'` searches path, title and labels.
  - Results are `{document_id, version_id, path, line}` plus `incomplete` when the statement bound is reached.
- **`rankWorkingBodies(tx, bodies, query)`** (exported for Story Play). It ranks working text with the same per-chunk expression: `chunkBounds` offsets, then `to_tsvector('simple', substr(...))` in SQL. A working 8 MiB body therefore never builds a whole-body vector either. Story Play merges its results under the same order, before `limit`.
- **`documentHistory(db, scope, documentId, authorize)`:** versions at authorized editions.
- **`grep()` on `editionFilesystem`:**
  - `pg_trgm` candidate narrowing that is newline-sensitive (`(?n)`) and always a superset (R1-7);
  - exact line matching in JavaScript, with the shared exported `extractLines(body, regex, bounds)` and Mastra's `maxCountPerFile`, `maxTotalMatches` and `contextLines`.
  - **Deterministic progression:** candidates are taken in path (`C`), then `document_id`, order and fetched in pages. Scanning stops at the first bound (matches, bytes scanned 64 MiB, statement timeout) and reports `incomplete`; the same call always yields the same prefix.
- **Authorization.** Every function runs the caller's `authorize(tx)` first, in its own transaction (R1-10).
- **Masking.** Every function accepts `maskedDocumentIds`, so the Story Play overlay can exclude base documents that have working rows.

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

**Authority.** [RET E2](../../../../open/domain-capabilities/retrieval/E2-CONSOLIDATED.md) §2–§3. RET E1-NATIVE-RESULTS:35–37 on bounds and ranking. RET-E2-D1 sets the UTF-16 columns.

**Safety.** Authorization scope is resolved before the query. Ranking, counts and limits apply only after scope filtering. Statement timeouts and page maximums apply; over a bound, the result is an explicit `incomplete`, never a silent miss.



[TASKS](SUBTASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](VERIFICATION.md).
