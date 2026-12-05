# WVW-01 | Tasks (PLANNED)

**Prerequisites:**

- a commission;
- the custodian dependency commit on the target;
- a linked worktree on `change/wvw-01-document-collections`;
- a passing branch guard.

**Writes:** only `packages/platform/document-collections/**`, plus, in T06 only, the migration-stream files named in the group README.

**Read:** the [SOURCE-MAP](SOURCE-MAP.md), plus the anchors in each card.

## T01 | Package and tables | PLANNER-READY

- **DEPTH:** standard.
- **Requires:** custodian commit.
- **May write:**
  - `package.json` (name, `exports` `.` and `./db`, scripts, without dependency blocks);
  - `tsconfig*.json`, `README.md`;
  - `src/db/tables.ts`;
  - `src/index.ts`.
- **Must not write:** dependency sections, other packages.
- **Read:**
  - `packages/platform/authn/package.json` (ESM template);
  - `packages/commerce/usage/src/db/` (table style);
  - `.agents/rules/stack-data.md`;
  - LIB E1 §3;
  - LIB E2 §2.
- **Algorithm:**
  - Define eight Drizzle tables with explicit snake_case names: the LIB E1 §3 six, `document_body(sha256 text PK CHECK 64 hex, text text NOT NULL, utf8_bytes integer CHECK 0..8388608)`, and `document_search_chunk(body_sha256 FK → document_body, chunk_ordinal integer, start_cp integer, end_cp integer, tsv tsvector NOT NULL, PK (body_sha256, chunk_ordinal))`.
  - Constraints:
    - uuid PKs and `timestamptz`;
    - text + CHECK enums;
    - FKs `restrict`;
    - partial unique open `(collection_id, path)`;
    - half-open edition interval CHECK;
    - GIN on `document_search_chunk.tsv`;
    - GIN `gin_trgm_ops` on `document_body.text`.
  - Omit managed class columns (held).
- **Test:** unit test that the table names and columns match a literal list.
- **Negative:** no `jsonb` for typed fields; no cascade.
- **Stop:** a needed column is not determined by LIB E1 §3 or E2 §2.
- **Receipt:** files, test count.

## T02 | Ordinary collections and grants | PLANNER-READY

- **Requires:** T01.
- **May write:** `src/collections/**`, `src/operations.ts`, `test/unit/**`.
- **Read:**
  - LIB E1 §2–§3 (named access, last owner, receipt);
  - `stack-data.md` (transactions).
- **Algorithm:**
  - `createCollection(db, actor, {operationId, title})` creates the root, the genesis edition 0, the first owner grant and a receipt in one transaction.
  - `setGrantRole` and `revokeGrant`: root `FOR UPDATE`, then actor = owner, then the last-owner rule, then a receipt.
  - Replay with the same `operationId` and digest returns the stored result. A different digest raises `operation-conflict`.
- **Test:** unit tests of the pure validation (roles, digest).
- **Negative:** a non-member and a missing collection get the identical `not-available` shape.
- **Stop:** an authorization rule is not in LIB E1 §2.
- **Receipt:** files, tests.

## T03 | Edits, editions and reads | PLANNER-READY

- **Requires:** T02.
- **May write:** `src/documents/**`, `src/editions/**`, `src/bodies.ts`, `test/unit/**`.
- **Read:**
  - LIB E2 §3 call chain;
  - LIB E1 §3 (path envelope, per-edition algorithm) and §4 (CAS, no-op, A→B→A).
- **Algorithm:**
  - Hash the body outside the transaction.
  - Inside the transaction:
    1. root `FOR UPDATE`;
    2. grant owner or editor;
    3. CAS on the expected version;
    4. `INSERT document_body … ON CONFLICT DO NOTHING`;
    5. for a newly inserted body only, insert its chunks: offsets from the exported pure `chunkBounds(text)` (below), each row `to_tsvector('simple', substr(text, start_cp + 1, end_cp - start_cp))`. Never refuse the body for search reasons;
    6. close the open intervals;
    7. validate the final path set, including rename swaps and file/ancestor collisions;
    8. insert versions, the edition and the receipt.
  - A same-body edit is a no-op: no version, but a receipt.
  - Batch: base edition plus expected member versions; typed create, update, rename, remove and restore.
  - Reads at `EditionRef`: `listDocuments`, `readDocument` (full or UTF-16 range), `listDocumentHistory`, `getCurrentEdition`.
- **`chunkBounds(text)`** (exported, pure, shared with Story Play for working documents):
  - Offsets are in Unicode code points (PostgreSQL `substr` semantics).
  - Chunks are at most `CHUNK_MAX_CP = 4096` code points (a named constant). Each ends at the last paragraph break (`\n\n`) in the window, else the last line break, else the last whitespace; otherwise it splits at the limit.
  - The size respects PostgreSQL's `tsvector` limits: 16,383 is the maximum token position, and 256 is the maximum number of positions per lexeme, both of which affect phrase matching; and 1 MB is the maximum vector size.
  - The native N01 case qualifies the size on adversarial input: all-unique tokens, one repeated token, and very long lines. It asserts no position overflow in any chunk, and that phrase queries inside a chunk match.
  - No token counting.
  - A phrase that crosses a chunk boundary is not matched by ranked search; `grep` still finds it. This is a documented limit.
- **Test:** unit tests of path envelope, NUL rejection, the 8 MiB bound, UTF-16 range math with astral characters, and `chunkBounds` (line-break ends, the long-line split, astral characters, an empty body gives no chunks, deterministic output).
- **Negative:** never truncate; reject NFC-unsafe paths instead of normalizing them.
- **Stop:** the envelope rules conflict.
- **Receipt.**

## T04 | Adoption and managed publication | PLANNER-READY

- **Requires:** T03.
- **May write:** `src/adoption/**`, `src/managed/**`, `test/unit/**`.
- **Read:** LIB E1 §4 (frozen adoption) and §5 (managed contract, lock order); CAM E1 §6 lock order.
- **Algorithm:**
  - `requireAdoptableEdition(tx, actor, {collectionId, edition})` locks the source root, checks active ordinary access to that edition, and returns the pin. The consumer persists the FK in its own transaction.
  - `createManagedCollection(tx, manager, op)`: managed mode, `manager_scope_id`, genesis, no grants.
  - `prepareManagedEdition(db, manager, base, changes)` validates outside SQL and returns `PreparedManagedEdition` with exact bodies and hashes.
  - `commitManagedEdition(tx, manager, prepared)` locks the managed root, checks the exact base, then applies as in T03 and writes the receipt.
  - Ordinary routes refuse managed roots.
- **Test:** unit tests of preparation validation.
- **Negative:** a stale base is refused; there is no latest fallback.
- **Stop:** the caller needs lock order beyond CAM E1 §6.
- **Receipt.**

## T05 | Read-only edition provider | PLANNER-READY

- **Requires:** T03.
- **May write:** `src/adapters/mastra-filesystem/**`, `test/unit/**`.
- **Read:** LIB E2 §4; the specimen `work/designs/committee/domain-wave-v/walkthroughs/specimens/mastra-reuse/workspace-reuse/mastra-env.mjs`.
- **Algorithm:**
  - `editionFilesystem({db, edition, authorize: (tx) => Promise<void>})` implements `readFile`, `readdir`, `exists`, `stat` (`modifiedAt` = version creation time), `getInfo` and `readOnly: true`.
  - **Every** read method runs `db.transaction(async (tx) => { await authorize(tx); …read… })`. `authorize` is called first, in the same transaction, before any document data is read. WVW-02 adds `grep` under the same rule.
  - Writes throw Mastra `PermissionError`.
  - There is no `resolveAbsolutePath`.
- **Test:**
  - a stub `authorize` that throws makes every read method refuse, with no data query issued;
  - `authorize` receives the same `tx` as the data read.
- **Stop:** Mastra calls a provider method outside this list.
- **Also tested:** `resolveAbsolutePath` is absent and writes refuse.
- **Negative:** no absolute or host path appears in any output.
- **Stop:** the Mastra interface differs at 1.82.0.
- **Receipt.**

## T06 | Migration, registry and native suite | PLANNER-READY

- **Requires:** T01–T05, and a merge of the current target head.
- **May write:**
  - the migration-stream files (group README);
  - `src/db/index.ts`;
  - `test/fixtures/postgres.ts` (PD-5);
  - `test/integration/*.integration.ts`.
- **Read:**
  - commit `f602aae0c`;
  - `packages/foundation/db/test/integration/db.integration.ts`;
  - `tools/db-migrations/src/registry/usage.ts`.
- **Algorithm:**
  - Add the registry re-export, `@offscreen/document-collections: workspace:*` in `tools/db-migrations/package.json` (with the lockfile; R1-13), and `CREATE EXTENSION IF NOT EXISTS pg_trgm`.
  - Run `drizzle-kit generate` and update the baseline, the journal tests and the rolling guard index.
  - Write the native tests LIB-Q1–Q3 and the chunk-storage case (an 8 MiB body of unique tokens is stored, and its chunks are all present) behind `DB_TEST_ADMIN_URL`. They skip only when it is unset and report NOT RUN. These form gate N01, which must pass before join.
- **Stop:** the migrate role cannot create `pg_trgm`. Record it; do not grant superuser.
- **Receipt:** the generated migration name, and all commands.
