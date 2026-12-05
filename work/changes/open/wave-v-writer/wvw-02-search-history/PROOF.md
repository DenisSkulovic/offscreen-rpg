# WVW-02 | Proof

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Package build, typecheck and test, including the offline line and column equivalence against Mastra local grep; module-graph shows no new violation |
| RET-Q1 native | Join | Provider grep vs Mastra local grep: identical line and UTF-16 column (astral characters), `^`/`$` on later lines, bounds, deterministic `incomplete` prefix, masking, `authorize(tx)` before counts. **Threshold (proposed, for reviewer confirmation):** p95 at most 1 s over 5k documents plus one 8 MiB body on the reference cluster |
| RET-Q2 native | Same | Trigram index size and write cost on a 2.6 MB body |
| RET-Q3 native | Join | The 46-case lexical suite, plus websearch AND, `OR`, phrase and `-term` cases on small and 8 MiB multi-chunk bodies, against `document_search_chunk`. Recall: every expected document is returned for every case except the documented cross-chunk phrase. **Threshold (proposed):** p95 at most 300 ms over 5k documents |
