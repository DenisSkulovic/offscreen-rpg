# WVW-01 | Document Collections core

**State: DONE at source scope 2026-12-05 (owner commission).** [Group](../../../../open/wave-v-writer/README.md). Source on `change/wvw-01-document-collections` (cca208822, baa4735ac). Unit 35/35; native gate N01 (LIB-Q1–Q3 plus chunk storage) 17/17 on a disposable PostgreSQL 18.7; migration 0003 with pg_trgm and a runtime least-privilege tail. Accepted deviations: CommonJS package with the `@offscreen/db` Db type; invented bounds (title 200, media type 255, labels 32x64, batch 256 changes / 8 MiB); replay order lock, membership, receipt, owner check; application-side chunk slicing with batched inserts in place of per-chunk SQL substr (same offsets, proven natively).

**Outcome.** A new package `packages/platform/document-collections` (`@offscreen/document-collections`).

- **Tables and migration.** The seven LIB relations plus `document_search_chunk` (PD-3, chunked per OD-4/R3), the `pg_trgm` extension, and one generated migration. The migration package gains `@offscreen/document-collections` in T06.
- **Ordinary collections.** Ordinary collections with a first owner, plus grants under the last-owner rule.
- **Edits.** Batch edits and single body edits that each produce exactly one edition, with version CAS and immutable deduplicated bodies.
- **Reads.** Reads at an exact `EditionRef`.
- **Trusted composition operations:**
  - `requireAdoptableEdition(tx, …)` (adoption validation);
  - `createManagedCollection(tx, …)`;
  - `prepareManagedEdition` and `commitManagedEdition(tx, …)`.
- **Read-only provider.** A read-only `editionFilesystem` implementing Mastra `WorkspaceFilesystem`, without `resolveAbsolutePath`. Every read runs in its own transaction, which first calls the consumer's `authorize(tx)` (R1-10). Collections defines no story rules.
- **Search chunks.** A body is never refused because of its search representation. Each body is split into bounded chunks, each with its own `tsvector`, so the PostgreSQL 1 MB `tsvector` ceiling is never reached (OD-4, chunked alternative selected in R3).

**Authority.** Candidate §5 step 1. [LIB E2](../../../../../designs/open/library/E2-CONSOLIDATED.md) §2–§4. [LIB E1](../../../../../designs/open/library/E1-CANDIDATE.md) §3–§5: relations, path envelope, CAS and managed contract. LIB-E2-D1 sets the 8 MiB body ceiling. RET E2:36 places the projection.

**Not in scope** (held, still required):

- `copyCollection`;
- public visibility;
- retire and restore;
- managed access classes (opaque class sets of LIB E1 §5);
- search queries and `grep` (WVW-02);
- any route, app or Worker change.

**Safety:**

- Every write takes the root `FOR UPDATE` and checks a fresh grant inside the transaction.
- No network, object storage or hashing work runs inside the transaction.
- Every operation writes an operation receipt for exact replay.
- Adopted reads never check upstream grants.
- A mount is never a grant.

**Execution.** One coordinator, serial T01→T06; T05 may overlap T04. [TASKS](TASKS.md), [SOURCE-MAP](SOURCE-MAP.md), [PROOF](PROOF.md). On the Change branch, in the Change worktree, the worker creates the package's `package.json` (name, exports, scripts) together with its first source. The custodian adds the dependency block and the lockfile update on that same Change branch before the first build. Nothing is committed to the integration branch for a package before its Change joins. Dependency block: `@mastra/core` `catalog:`, `drizzle-orm` `catalog:`, `pg 8.23.0`, `zod 4.6.7`, `@offscreen/db`. Workers do not edit dependency sections or the lockfile (R1-13).

**Closure.** Source gate G01 **and** native gate N01 (LIB-Q1–Q3 plus the chunk storage case) before join. This is the early PostgreSQL release gate: WVW-02 and WVW-04 are not dispatched until N01 passes. N01 needs an authorized disposable PostgreSQL 18 cluster, and is NOT RUN at planning.

