# STO-SIMP-02 | Review record

## Built-result review of `1b1637817` — REVISE (A5 only)

Recorded from the independent reviewer's verdict (ChatGPT, 2026-12-10). Reviewed main: `d451115475a97449c3948ff8f68ba9356891cf6d`.

- **A1–A4:** accepted.
- **H01:** remove the unlanded A5 catalogue index (declaration, migration SQL, snapshot, journal entry) by a non-destructive corrective commit; keep the specimen and its results as evidence. The ordered index significantly improves the unconnected general catalogue but causes an approximately sixfold regression in the connected selectable catalogue on the tested sparse-eligibility workload. Reconsider it with a selective eligibility-first query when the general catalogue receives its production consumer; no query rewrite commissioned.
- **Part B:** retain the incumbent skill storage (`skill_version`, `skill_blob`, revision-skill links, the PostgreSQL `BlobStore` adapter, native Mastra versioned skill sources). Reject `@mastra/pg` (no direct preservation of the Drizzle transaction, digest identity, UUID foreign keys and immutability) and eager per-mission bundle hydration as the default (memory and transfer scale with permitted skill sizes and activity concurrency); no compensating cache.
- **Record only:** the inherited migration-tool fixture failures, runtime blob reads without hash recomputation, and the lone-surrogate text-ingress limitation.

Corrected candidate: revert `e7c0be145`, records `9d11f9430`, `aacd4639b`, `4af6ecc12`.

## Focused confirmation of `4af6ecc12` — ACCEPT

Recorded from the independent reviewer's verdict (ChatGPT, 2026-12-10). Verified main: `dfad7142a23dacb9f5f914971c87c2b2a6246b4c`.

> H01 is resolved. Independent tree comparison confirms that A1–A4, their tests and the storage specimens are unchanged, except for removal of the rejected catalogue index declaration. No migration or migration-tool files differ from main. Native integration proof at `aacd4639b` is accepted for the final documentation-only successor.

Pre-closure corrections, applied on the branch before the join:

1. The README storage explanation states the actual transaction boundaries: each skill version commits with its blobs in its own transaction; the profile revision, revision-skill links and (for a built-in) release record commit together in the subsequent profile transaction.
2. README links point to the archived Change and evidence.
3. The catalogue index deferral, storage decision, inherited fixture failures and integrity limitations are preserved.
4. The Change record states that reproducing the catalogue index specimen requires the experimental index, which is intentionally absent from the integrated schema.
