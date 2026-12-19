# TP-05 | One migration moves both tables' rows into the store exactly, or stops

**Type:** Feature
**State:** Proposed
**Blocked:** no (after TP-03 and TP-04 are built)
**Parent:** [TP-E1](../EPIC.md)
**Target branch:** `implementation/text-persistence`. TP-03, TP-04 and TP-05 join in one merge.
**Selected by:** not selected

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

- **Algorithm:** the design's [migration](../../PROPOSAL.md#migration), steps 2–7, in one transaction, with the guards of migration N in force ([the migration split](../EPIC.md#the-migration-split)).
  - Scopes are created from both tables.
  - `story_text` is copied with the same ids.
  - Erased stories are recognized by `story_text.erased_at` or `story_attempt.cancel_requested_at`, and their scope is marked with the earliest such time.
  - The migration stops on:
    - a story with both erased and live texts;
    - a story with cancellation evidence and a live text.
  - `collection_content` is copied through a temporary id map, with bases remapped. Versions and search rows are given their text id through the same map.
  - Each text is inserted with its final base and erased state in a single `INSERT … SELECT`.
  - `story_id` is backfilled down the chain, step → attempt → calls and revisions.
  - The assertions of step 6 run, including scope consistency. A mismatch raises, naming counts only.
  - Then retarget, drop `body_sha256` and the digest keys, drop both tables.
- **Stop:** a step the guards refuse. Report it; never disable a guard.

### T02 | Reconstruction and abort tests | Ready after T01

- **Tests:** a real-PostgreSQL test in `tools/db-migrations` builds the history through N and seeds the old tables with codec frames:
  - raw, zstd, delta, a 32-deep chain and an empty text;
  - DC bodies shared by several versions, and searchable texts with chunks;
  - an erased story, and a story erased while its opening attempt ran, before any text.

  It migrates, then checks that every id reads back exactly through the store, every reference resolves in its own scope, and every erased story's scope and texts are erased. One abort test per stop case and per assertion family seeds the violation, then checks that the migration raised and that the old tables are unchanged.

### T03 | Read-only preflight | Ready after T01

- **Mechanism:** a command in `tools/db-migrations` that runs the migration's stop checks and assertion queries as `SELECT`s, in a read-only transaction, and prints counts only. It exists so the owner can check a database of theirs before deciding to apply. Running it against any existing database is not authorized in this epic.
- **Tests:** on the seeded fixtures of T02, it reports the same stop cases the migration raises, and it refuses a writable session.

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
