# @offscreen/document-collections

Collaborative document collections on ordinary PostgreSQL: ordinary collections with named grants, immutable deduplicated bodies, batch edits that each produce one edition, and exact-edition reads. Selected by [WVW-01](../../../work/changes/open/wave-v-writer/wvw-01-document-collections/CHANGE.md); contract in [LIB E1 §2–§4](../../../work/designs/open/library/E1-CANDIDATE.md) and [LIB E2](../../../work/designs/open/library/E2-CONSOLIDATED.md).

**Status: source only, in construction.** Private workspace, unconsumed by any app. No migration yet (WVW-01 T06). Trusted managed/adoption operations and the read-only Mastra provider arrive in later tasks. Held: copy, public visibility, retire/restore, managed access classes, search queries.

## Layout

| Path                | Content                                                                         |
| ------------------- | ------------------------------------------------------------------------------- |
| `src/db/tables.ts`  | Eight Drizzle tables (`./db` export, for `tools/db-migrations`)                 |
| `src/operations.ts` | Executor types, canonical digest, operation receipts, root lock, shared results |
| `src/collections/`  | `createCollection`, `setGrantRole`, `revokeGrant`                               |
| `src/documents/`    | Path envelope, batch/single edits, `chunkBounds`                                |
| `src/editions/`     | Reads at an exact `EditionRef`, history, current edition                        |
| `src/bodies.ts`     | Body validation and hashing (outside the transaction)                           |

Every write locks the collection root `FOR UPDATE`, checks a fresh grant, and writes an operation receipt. No network or hashing runs inside a transaction.
