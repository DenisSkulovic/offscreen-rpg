# LIB-E1-R01 | proof

Source SHA: see archive commit parent on `change/lib-e1-r01-revision-identity` (baseline `1e4efbdf7`).

| Check | Result |
| --- | --- |
| `pnpm --filter @offscreen/library test` (build + fixtures + node --test) | PASS 186/186 (was 160) |
| `node tools/db-migrations/scripts/check-history.mjs` | PASS, `0026_snapshot.json` (91 tables) |
| `node scripts/check-schema.mjs` (tools/db-migrations) | PASS |
| `pnpm test` tools/db-migrations (registry pin updated: digest `1536c655…aba99d`, 27 entries, terminal `0026_library_revision_id_sha256`) | PASS 14/14 |
| `pnpm --filter @offscreen/db-migrations build` | PASS |

**Negative:** UUID, 32-hex, 63-, 65-char and uppercase revision identities refuse in `parseRevisionRef`, `parseScopedRevision`, `parseSha256` and the stored-row `readAdoption` path (ZodError on `revisionId`). Real D01 `DocumentVersioning` create/revise/read digests are 64 lowercase hex and survive the Library conversion unchanged. Offline drizzle config proves `text` columns and both CHECK names; migration 0026 SQL contains ALTER TYPE and ADD CONSTRAINT.

**Recorded limitations (not claimed closed):**
- NOT RUN: native PostgreSQL catalog/CHECK enforcement, migration apply and full round trip (LIB-E1-12). The recording store does not enforce SQL CHECKs.
- Golden-vector fixtures in adoption-contract/commitments/seal-contract still use zero-padded but valid SHA-256-shaped revision ids (`…0004`, `…0009`, `…000c`); re-pinning them would change pinned golden digests. Owner/planner may require this under R05/R06.
- No recording-store end-to-end workbench origin→receipt→row→selection→parent test exists; `confirmedRefFromD01` and `revisionIdFromSql` are covered via `parseSha256`/`readAdoption` only, not a runtime SQL read test. Candidate for LIB-E1-12/R05.
- Superseded by audit H09: the revision-identity acceptance claims of LIB-E1-02..11. Historical receipts unchanged.
