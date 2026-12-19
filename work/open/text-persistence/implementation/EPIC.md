# TP-E1 | One implementation of persisted versioned text

**State:** Proposed

**Standing:** planned 2026-12-20 from the [baselined design](../PROPOSAL.md) (revision 5, `3ff501f83`). [Plan review 01](../reviews/plan-review-01.md) found three High findings, all closed; its [confirmation](../reviews/plan-review-01-confirmation.md) approved the plan at `7a38d6464`. Not selected; awaiting the owner's selection.

**Outcome:** Document Collections and Story Play store, read and erase text only through [Text Versioning's store](../../../../packages/foundation/text-versioning/CONTRACT.md#stored-texts); `collection_content`, `story_text` and both content modules are gone; existing rows migrate exactly, in one atomic cutover, or the migration stops.

**Done:** every TV, DC and SP statement the [TP-01 baseline](tp-01-requirements/ISSUE.md) marks `(not built)` passes its specification test and loses the mark; the retained DC and SP suites pass; the reconstruction and abort tests of the cutover migration pass on disposable PostgreSQL; no table other than `stored_text` holds frames. Applying the migration to any existing database is outside this epic and needs the owner's separate authorization ([data status](#permissions)).

**Branch:** integration branch `implementation/text-persistence`, cut at selection from `design/text-persistence` at the reviewed plan's commit, as Story Play renewal did. Each issue has its own `change/tp-0n-…` branch and worktree and joins the integration branch with an ordinary `--no-ff` merge. The epic lands on `main` as a whole after its acceptance.

## Issues

| Issue                                       | Outcome                                                                                                       | Owns                                                                                     | Base                            |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------- |
| [TP-01](tp-01-requirements/ISSUE.md)        | The store and its consumers are baselined; their specification tests exist and fail                           | requirement sets, spec tests                                                             | built `dd88e7c95`               |
| [TP-02](tp-02-store/ISSUE.md)               | The store works on its own tables, with PostgreSQL enforcing scope, immutability and erasure                  | `packages/foundation/text-versioning`, migration N, `tools/db-migrations` registry entry | after TP-01                     |
| [TP-03](tp-03-story-play-cutover/ISSUE.md)  | Story Play uses the store, its records carry their story, and late work after erasure leaves no readable text | `packages/domain/story-play`                                                             | after TP-02                     |
| [TP-04](tp-04-collections-cutover/ISSUE.md) | Document Collections uses the store, with versions and search keyed by stored-text id                         | `packages/platform/document-collections`                                                 | after TP-02                     |
| [TP-05](tp-05-cutover-migration/ISSUE.md)   | One migration moves both tables' rows into the store exactly, or stops                                        | migration N+1, snapshot, schema baseline fixture, migration tests                        | after TP-03 and TP-04 are built |
| [TP-06](tp-06-reconciliation/ISSUE.md)      | Every affected specification, README and view describes what was built                                        | documentation                                                                            | after TP-05 joins               |

## Dependencies

| Relationship | Issues                                                                                         | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source       | TP-01 → TP-02                                                                                  | TP-02 builds to the baseline and removes its todo marks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Source       | TP-02 → TP-03, TP-04                                                                           | Both call the store and reference `stored_text(scope_id, id)`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Independent  | TP-03 ∥ TP-04                                                                                  | Separate packages, registries and tests; neither generates a migration.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Source       | TP-03, TP-04 → TP-05                                                                           | The migration is generated from their combined schema.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Acceptance   | TP-03, TP-04 ↔ TP-05                                                                           | Their database suites pass only on the migrated schema. **The three join the integration branch in one merge** after the joint gate, as the design requires (one schema change).                                                                                                                                                                                                                                                                                                                                                                          |
| Source       | TP-05 → TP-06                                                                                  | Reconciliation describes the joined result.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| External     | Entitlements `change/ent-retire-daily-steps` → TP-02 T01                                       | It owns migration `0024`, its snapshot, the schema baseline fixture and the registry identity test. TP-02 generates migration N only after `0024` is on the integration branch (merged from `main`); until then T01 builds everything except the generated files.                                                                                                                                                                                                                                                                                         |
| External     | Usage metering (`change/usg-d02-01-specification-tests`, `design/usg-metering`, USG-D02-02/03) | Agreed with the Usage session on 2026-12-20: whichever migration lands first takes the next free number, and the other regenerates its migration, snapshot, journal and baseline fixture on top; neither hand-edits the other's. USG-D02-02 adds one Usage-only metering migration, likely before TP's. USG-D02-03 edits Story Play `admit.ts`, `model-call/transitions.ts`, `inspection/steps.ts` and the spec harness route with no column changes. These are textual merges with TP-03; `story_attempt` and `story_model_call` columns are TP's alone. |

Shared resources and their single owners: migration files, snapshots and the schema baseline fixture belong to TP-02 T01 (migration N) and TP-05 T01 (migration N+1), never both at once. The lockfile belongs to TP-02. The Story Play test harness (`test/spec/harness.ts`, also edited by Entitlements) belongs to TP-03 and merges textually. `commands/admit.ts` (also edited by Entitlements) belongs to TP-03 T01.

## The migration split

The design creates the guard triggers after the migration's data steps, so they never block its own copy (review 03 R3-L1). The plan builds that as two migrations, so the store can be proven before the cutover:

- **N (TP-02):** `text_scope`, `stored_text`, their grants and guard triggers, on empty tables. Old tables and code are untouched; nothing writes the new tables until TP-05.
- **N+1 (TP-05):** the data steps, assertions, retargeting and drops of the design's migration, with the guards **in force**. Each step writes only what the guards admit: a text is copied with its final base and erased state in one `INSERT … SELECT`, and a scope's mark goes from null to set. A step the guards refuse is a defect of the step, never a reason to disable a guard. If a required step cannot be written that way, TP-05 stops and the plan returns to review.

This is the one refinement of the design the plan makes; plan review 01 judges it.

## Joint merge of TP-03, TP-04 and TP-05

1. **Code review.** TP-03 and TP-04 are built on their own branches from the integration branch and get their own code reviews. Their locally generated migrations are never committed.
2. **Joint branch.** The TP-05 branch is cut from the integration branch, then merges `change/tp-03-…` and `change/tp-04-…` with `--no-ff` once both are reviewed.
3. **Fixing defects.**
   - A defect the joint gate finds in Story Play or Document Collections is fixed on its own branch and merged again into TP-05.
   - A migration defect is fixed on TP-05.
4. **Integration.** After the joint gate passes, the TP-05 branch merges into the integration branch with `--no-ff`, carrying all three.
5. **Acceptance.** TP-03 and TP-04 are accepted only after the joint gate.

## Permissions

Selection authorizes: the integration branch and issue worktrees; local builds; disposable provider-free PostgreSQL containers started and stopped by the developer; pushes of the integration and issue branches. It does not authorize: inspecting, migrating or resetting any existing database (the owner's local development databases included); deployment; paid provider calls; force-pushes. **Existing database contents and developer-only data status remain unconfirmed by the owner.** The read-only preflight of TP-05 is built, never run against an existing database, inside this epic.

## Verification points

| Point                              | What runs                                                                                                                                            | Where                                             |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Each subtask                       | its named spec tests, `pnpm check:structure`                                                                                                         | its worktree, one disposable PostgreSQL           |
| TP-02 join                         | TV unit, surface and store suites; migration review suite                                                                                            | TP-02 worktree                                    |
| Joint gate (TP-03 + TP-04 + TP-05) | DC and SP unit, integration and durable suites; TV suites; `tools/db-migrations` tests including reconstruction and abort                            | the TP-05 worktree with TP-03 and TP-04 merged in |
| Epic acceptance                    | the whole affected set once on the integration branch; `pnpm docs:check`; the API and scripted play journey (`dev:play` on a fresh disposable stack) | integration branch, test lead                     |

The scripted play journey runs only on a freshly created disposable stack, never on an existing development database. Before running it, the test lead confirms from the `dev:play` source which database it attaches to. If it can reach an existing Compose database, the journey uses a separately named stack, or the step stops.

## Footprint (estimate; actuals at closure)

| Unit                 | Source     | Tests              | SQL                                                |
| -------------------- | ---------- | ------------------ | -------------------------------------------------- |
| text-versioning      | +260       | +450               |                                                    |
| document-collections | −401, +170 | moved to the store |                                                    |
| story-play           | −333, +120 | +race tests        |                                                    |
| db migrations        |            |                    | +~60 (N), +~220 (N+1) hand-written, plus generated |
| tools/db-migrations  |            | +~250              |                                                    |

Net hand-written TypeScript source about −210 lines.
