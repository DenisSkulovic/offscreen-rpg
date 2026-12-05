# WVW-01 | Document Collections core

**State: PLANNED. Not commissioned and not reviewed.** [Group](../README.md). Planning base `main` `5a11570e9`. Target `implementation/domain-wave-v`. Branch `change/wvw-01-document-collections`.

**Outcome.** A new package `packages/platform/document-collections` (`@offscreen/document-collections`).

- **Tables and migration.** The seven LIB relations plus `document_search_body` (PD-3), the `pg_trgm` extension, and one generated migration.
- **Ordinary collections.** Ordinary collections with a first owner, plus grants under the last-owner rule.
- **Edits.** Batch edits and single body edits that each produce exactly one edition, with version CAS and immutable deduplicated bodies.
- **Reads.** Reads at an exact `EditionRef`.
- **Trusted composition operations:**
  - `requireAdoptableEdition(tx, …)` (adoption validation);
  - `createManagedCollection(tx, …)`;
  - `prepareManagedEdition` and `commitManagedEdition(tx, …)`.
- **Read-only provider.** A read-only `editionFilesystem` implementing Mastra `WorkspaceFilesystem`, without `resolveAbsolutePath`.

**Authority.** Candidate §5 step 1. [LIB E2](../../../../designs/open/library/E2-CONSOLIDATED.md) §2–§4. [LIB E1](../../../../designs/open/library/E1-CANDIDATE.md) §3–§5: relations, path envelope, CAS and managed contract. LIB-E2-D1 sets the 8 MiB body ceiling. RET E2:36 places the projection.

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

**Execution.** One coordinator, serial T01→T06; T05 may overlap T04. [TASKS](TASKS.md), [SOURCE-MAP](SOURCE-MAP.md), [PROOF](PROOF.md). The custodian creates the package manifest and dependency block (`@mastra/core` `catalog:`, `drizzle-orm` `catalog:`, `pg 8.23.0`, `zod 4.6.7`, `@offscreen/db`) on the target branch immediately before dispatch (R1-13). Workers do not edit dependency sections or the lockfile.

**Closure.** Source gate G01 before join. Native LIB-Q1–Q3 are NOT RUN; they are owned by the acceptance lead and are indispensable before the group's owner acceptance.

## R1 corrections

These bind over any conflicting text above; the contracts are in the [group README](../README.md#review-corrections-r1-independent-audit-of-6bec7e47f-2026-12-05).

- **R1-8:** no `body-not-indexable` refusal. Store a NULL vector on overflow, written in a savepoint (OD-4, approved in R2).
- **R1-10:** `editionFilesystem` takes an `authorize(tx)` callback, run first in the transaction of every read, `grep` included. The consumer supplies it, and Collections defines no story rules.
- **R1-13:** the T06 migration Change also adds `@offscreen/document-collections` to `tools/db-migrations/package.json`.
