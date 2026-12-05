# WVW-02 | Tasks (PLANNED)

**Writes:** only `packages/platform/document-collections/src/search/**`, `src/adapters/mastra-filesystem/**`, `src/index.ts` and `test/**`. No schema change: WVW-01 owns the projection.

## T01 | Line extractor and dialect | PLANNER-READY

- **Requires:** WVW-01 joined.
- **May write:** `src/search/lines.ts`, `src/search/dialect.ts`, `test/unit/**`.
- **Read:**
  - RET E2 §3;
  - the Mastra local grep (`@mastra/core` `workspace` local filesystem `grep`) at 1.82.0, for line and column semantics;
  - `work/designs/open/retrieval/specimens/line-range.mjs`.
- **Algorithm:**
  - `extractLines` splits on `\n`, keeps `\r`, and reports a 1-based line and a UTF-16 column that match Mastra's local grep.
  - `toCandidateSql(pattern, caseSensitive)` returns a PostgreSQL ARE `~`/`~*` predicate for the subset, or throws `UnsupportedGrepPatternError`.
- **Test:** the same corpus with astral characters, CRLF and BOM through both `extractLines` and Mastra's local grep, with identical results.
- **Negative:** a pattern with `\w`, a lookaround, a backreference or flags is refused.
- **Stop:** the Mastra local column semantics are ambiguous.
- **Receipt.**

## T02 | Provider grep | PLANNER-READY

- **Requires:** T01.
- **May write:** `src/adapters/mastra-filesystem/grep.ts`, `test/unit/**`.
- **Read:** RET E2 §2 (grep row); WVW-01 `editionFilesystem`.
- **Algorithm:**
  - Inside the edition scope, optionally under `path`: candidates = open members at the edition whose body matches `toCandidateSql` (trigram GIN, newline-sensitive `(?n)` and always a superset, per R1-7) and whose `document_id` is not in `maskedDocumentIds`.
  - Fetch candidate bodies in pages.
  - Apply `extractLines` until the bounds are reached, then return Mastra `{path, matches}`.
- **Test:** unit tests with a stub executor.
- **Negative:** no counts or paths outside the scope.
- **Stop.**
- **Receipt.**

## T03 | search_documents and history | PLANNER-READY

- **Requires:** T01.
- **May write:** `src/search/{search,history}.ts`, `src/index.ts`, `test/unit/**`.
- **Read:**
  - RET E1-NATIVE-RESULTS:35–37;
  - RET E1-SEARCH-MECHANICS:33;
  - the `retrieval/specimens/postgres-search.py` query shape.
- **Algorithm:**
  - Run one native SQL statement over scope members ⋈ `document_search_body` with `@@ websearch_to_tsquery('simple', $q)`.
  - Order by `ts_rank` desc, then `document_id`, then `version_id`, with a limit of 100 or less and a keyset cursor.
  - The `line` is found by localizing the first query term with `extractLines`. If it is not found, `line: null`, which marks a document lead.
  - Metadata mode: case-sensitive escaped `LIKE` over path and title.
  - `documentHistory` lists versions of one `document_id` at editions up to the scope's edition.
- **Test:** unit tests of input bounds and cursor encoding.
- **Negative:** an empty or negation-only query → `invalid-query`.
- **Stop.**
- **Receipt.**

## T04 | Native suite | PLANNER-READY

- **Requires:** T02 and T03.
- **May write:** `test/integration/search*.integration.ts`.
- **Algorithm:** RET-Q1–Q3 against the WVW-01 fixture. Port the existing 46-case lexical suite (`retrieval/specimens/postgres-search.py`) to TypeScript cases.
- **Stop:** the RET-Q1 equivalence fails; record the failing pattern class.
- **Receipt.**
