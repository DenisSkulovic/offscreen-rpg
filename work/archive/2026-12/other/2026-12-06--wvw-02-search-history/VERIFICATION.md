# WVW-02 | Proof

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Package build, typecheck and test, including the offline line and column equivalence against Mastra local grep; module-graph shows no new violation |
| RET-Q1 native | Join | Provider grep vs Mastra local grep: identical line and UTF-16 column (astral characters), `^`/`$` on later lines, bounds, deterministic `incomplete` prefix, masking, `authorize(tx)` before counts. **Provisional target (reviewer-endorsed):** p95 at most 1 s over 5k documents plus one 8 MiB body. The receipt records the corpus byte size, the hardware, cache state (cold and warm) and the query distribution. This is not a production guarantee |
| RET-Q2 native | Same | Trigram index size and write cost on a 2.6 MB body |
| RET-Q3 native | Join | The 46-case lexical suite, plus websearch AND, `OR`, phrase and `-term` cases on small and 8 MiB multi-chunk bodies, against `document_search_chunk`. Includes the passage-level cases (`dragon castle` across chunks: no match; `dragon -castle` across chunks: match). Recall: every expected document is returned under passage-level semantics. **Provisional target (reviewer-endorsed):** p95 at most 300 ms over 5k documents, with the same recorded conditions |

## Result (2026-12-06)

| Gate | Result |
| --- | --- |
| G01 source | Build, typecheck and unit 137/137, including line/UTF-16 column equivalence against Mastra's workspace grep tool |
| RET-Q1 native | 15 tests PASS: 30 patterns x case x context x per-file maximum vs Mastra grep, `^`/`$` on later lines, BOM/CRLF, masking, authorize-first, nonexistent/future edition, deterministic `incomplete` prefix and `GrepIncompleteError`, 1,300-run property loop (PostgreSQL narrowing never missed a JavaScript match after the astral fix) |
| RET-Q2 native | 2,600,041-byte body: trigram GIN 499,712 B (0.19x); insert 55 ms without index, 230 ms with trigram GIN; full product commit 618 ms; chunk GIN 4.69 MB |
| RET-Q3 native | 73 tests PASS: 46 specimen cases ported, websearch AND/OR/phrase/-term on small and 8.3 MB multi-chunk bodies, passage-level cases, ranking and keyset ties, metadata, masking, history, `rankWorkingBodies` equals stored-chunk ranking |
| Performance (provisional targets) | 5,001 documents, 21,424,473 bytes incl. one 8.3 MB body; 12 CPUs, 20 GiB, PostgreSQL 18.7 defaults (shared_buffers 128MB, jit on). After load and `VACUUM ANALYZE` (36 first-touch samples per kind): search p95 131 ms, grep p95 140 ms. After container restart: search 128 ms, grep 153 ms. Warm (n=1,440): search 128 ms, grep 140 ms. Targets 300 ms and 1 s met. Caveat: before the paging fix and before analyze, first-touch grep p95 was 1,575 ms (page re-execution plus an unanalyzed plan); OS page cache was not dropped |
| Independent diff review | No Critical/High; three Mediums (uppercase UUID mask fail-open, text carried through page window, classic exponential regex shapes, refused by the dialect; bounded matching time is not established) and Lows fixed in fcf47328f; `localizeLine` substring cosmetics left |
