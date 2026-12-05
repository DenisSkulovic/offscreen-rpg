# WVW-02 | Source map

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| WVW-01 `document_search_chunk` and `chunkBounds`, trigram GIN on `document_body.text` | Created by WVW-01 (planned) | Queried |
| WVW-01 `src/adapters/mastra-filesystem/` | Read-only edition provider without `grep` | Add `grep` |
| Mastra `FilesystemGrepOptions` 1.82.0 | `{pattern, path, caseSensitive, includeHidden, maxCountPerFile, maxTotalMatches, contextLines}` → `{path, matches:[{line, column, text, before, after}]}`; `UnsupportedGrepPatternError` exists | Implemented |
| `work/designs/open/retrieval/specimens/{postgres-search.py,line-range.mjs}`, `evidence/postgres-search-2026-12-05.txt` | 46/46 lexical native specimen (E1) | Ported as tests |
