# TP-05 | One migration moves both tables' rows into the store exactly, or stops

**Type:** Feature
**State:** Proposed
**Blocked:** no (after TP-03 and TP-04 are built)
**Parent:** [TP-E1](../EPIC.md)
**Target branch:** `implementation/text-persistence`. TP-03, TP-04 and TP-05 join in one merge.
**Selected by:** owner, 2026-12-20 (TP-E1 selected whole, TP-01 through TP-06)

## Outcome

Migration N+1 copies `story_text` and `collection_content` into the store, retargets every reference and drops both tables, all in one transaction. Its assertions either prove the copy exact or stop the migration with nothing changed.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:**
  - TV-26, TV-36, TV-37, TV-40, TV-41;
  - DC-68, DC-69, DC-70;
  - SP-130, SP-161, SP-163, SP-205;
  - the owner's constraints, verbatim in the design: "Never rewrite historical migrations, silently discard data, revive tombstones or mutate shared databases without authorization. If a safe transition cannot be established, stop before activation."
- **Open questions:** existing data status (owner). Nothing in this issue applies the migration to an existing database.

## Scope

- **In scope:**
  - migration N+1, generated from TP-03 and TP-04's combined schema, plus the hand-written data steps;
  - the snapshot, journal and schema baseline fixture;
  - the migration's tests;
  - the read-only preflight.
- **Out of scope:** applying the migration anywhere but a disposable test database.

## Subtasks

Order: T01 → T02 ∥ T03.

### T01 | The cutover migration | Ready

- **Algorithm:** the design's [migration](../../PROPOSAL.md#migration), steps 2–7, in one transaction, with migration N's guards in force ([the migration split](../EPIC.md#the-migration-split)).
- **Hand-ordered file.** Generate the migration from TP-03 and TP-04's combined schema, then reorder it by hand. The hand-written section is marked. When Entitlements or Usage numbering forces a regeneration, it is carried over unchanged and never re-derived.
- **Order of operations:**
  1. **Add nullable.** Add `story_id` to `story_attempt`, `story_model_call`, `story_tool_call` and `story_workspace_revision`, and `body_text_id` and `text_id` to the DC tables, all nullable.
  2. **Scopes:** every `story_id` of `story_text` and every `collection_id` of `collection_content`.
  3. **Copy `story_text`** with the same ids and its `created_at`. This is one `INSERT … SELECT` carrying each row's final base and erased state.
     - Legacy tombstones keep their encoding, depth and chain bytes, with payload and base null, which satisfies the tombstone-aware checks.
     - An erased row goes into a scope that is not yet marked. The insert guard refuses only live rows into erased scopes, so the copy precedes the marking.
     - The guard takes one shared scope-row lock per inserted row. That is acceptable on development data, and T02 measures it on its seed.
  4. **Erased stories.**
     - Mark each scope with the earliest `story_text.erased_at` or `story_attempt.cancel_requested_at`; the update goes from null to set.
     - Stop on a story with both erased and live texts.
     - Stop on a story with cancellation evidence and a live text.
  5. **Copy `collection_content`.**
     - First build a temporary map `(collection_id, digest) → new id` as its own table.
     - Then copy with one `INSERT … SELECT` that takes ids and remapped bases from the map and keeps `created_at`.
     - Fill `body_text_id` and the search `text_id` columns from the same map.
  6. **Backfill down the chain:** attempt from its step, then calls and revisions from their attempt or step. Stop on any row left null, including an attempt whose step is missing.
  7. **Assertions** (step 6 of the design), including scope consistency. A mismatch raises, naming counts only, before any key is added.
  8. `SET NOT NULL` on the new columns.
  9. Add the composite keys, validated.
  10. Drop the old single-column keys, `body_sha256` and the digest keys, then `story_text` and `collection_content`.
- **Stop:** a step the guards refuse. Report it; never disable a guard.

### T02 | Reconstruction and abort tests | Ready after T01

- **Tests:** a real-PostgreSQL test in `tools/db-migrations` builds the history through N and seeds the old tables with codec frames:
  - raw, zstd, delta, a 32-deep chain and an empty text;
  - DC bodies shared by several versions, and searchable texts with chunks;
  - an erased story, and a story erased while its opening attempt ran, before any text.

  The seed also covers an erased story that had texts and one that had none (the guard-order cases). One abort test raises after step 9, while the new composite keys and the old `story_text` keys both exist, and checks that everything rolls back.

  It migrates, then checks that every id reads back exactly through the store, that each `created_at` is kept, every reference resolves in its own scope, and every erased story's scope and texts are erased. One abort test per stop case and per assertion family seeds the violation, then checks that the migration raised and that the old tables are unchanged.

### T03 | Read-only preflight and reconciliation | Ready after T01

- **Mechanism:** one command in `tools/db-migrations`, always in a read-only transaction, printing counts only. Running it against any existing database is not authorized in this epic.
- **Modes:**
  - **Before migration N+1:** it runs the migration's stop checks and assertion queries as `SELECT`s, so the owner can check a database of theirs before deciding to apply.
  - **After:** it decodes and digest-checks every stored text through `readTexts`, and reports `present`, `erased`, `missing` and `corrupt` per scope. This is the design's reconciliation command (risks).
- **Tests:**
  - On T02's seeded fixtures, it reports the stop cases the migration raises.
  - After migration, it reports zero corrupt texts.
  - With one damaged frame, it reports exactly one corrupt text.
  - It refuses a writable session.

Every subtask's gate is `pnpm check:structure` and the migration review suite.

## Verification plan

- **Joint gate:** on this worktree with TP-03 and TP-04 merged in:
  - the TV, DC and SP unit, integration and durable suites;
  - the `tools/db-migrations` tests;
  - all on one disposable PostgreSQL, one suite at a time.
- **Not assigned here:** applying to existing databases (owner).

## Footprint

| Lines | Expected added                    | Expected removed |
| ----- | --------------------------------- | ---------------- |
| SQL   | ~220 hand-written, plus generated | 0                |
| Tests | ~250                              | 0                |
| Tool  | ~80                               | 0                |
