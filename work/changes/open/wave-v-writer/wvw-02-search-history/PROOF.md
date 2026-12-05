# WVW-02 | Proof

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Package build, typecheck and test, including the offline line and column equivalence against Mastra local grep; module-graph shows no new violation |
| RET-Q1 native | Join | Provider grep vs Mastra local grep: identical line and UTF-16 column (astral characters), `^`/`$` on later lines, bounds, deterministic `incomplete` prefix, masking, `authorize(tx)` before counts. **Provisional target (reviewer-endorsed):** p95 at most 1 s over 5k documents plus one 8 MiB body. The receipt records the corpus byte size, the hardware, cache state (cold and warm) and the query distribution. This is not a production guarantee |
| RET-Q2 native | Same | Trigram index size and write cost on a 2.6 MB body |
| RET-Q3 native | Join | The 46-case lexical suite, plus websearch AND, `OR`, phrase and `-term` cases on small and 8 MiB multi-chunk bodies, against `document_search_chunk`. Includes the passage-level cases (`dragon castle` across chunks: no match; `dragon -castle` across chunks: match). Recall: every expected document is returned under passage-level semantics. **Provisional target (reviewer-endorsed):** p95 at most 300 ms over 5k documents, with the same recorded conditions |
