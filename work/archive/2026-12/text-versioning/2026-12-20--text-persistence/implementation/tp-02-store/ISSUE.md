# TP-02 | The store works on its own tables, with PostgreSQL enforcing scope, immutability and erasure

**Type:** Feature
**State:** Done
**Blocked:** no. Entitlements' `0024` is on `main` at `e69993282` (verified 2026-12-20), and `0025` is unclaimed. T01 merges `main` into the integration branch before generating migration N, which takes the next free number at that moment under the epic's numbering rule.
**Parent:** [TP-E1](../EPIC.md)
**Target branch:** `implementation/text-persistence`
**Selected by:** owner, 2026-12-20 (TP-E1 selected whole, TP-01 through TP-06)

## Outcome

`@offscreen/text-versioning/store` and `/db` exist and meet TV-26–45; migration N creates `text_scope` and `stored_text` with their grants and guards. No consumer uses them yet.

## Requirements

- **Kind of change:** requirements change (built to the TP-01 baseline).
- **Requirements built to:** [stored texts](../../../../../../../packages/foundation/text-versioning/CONTRACT.md#stored-texts), [owned data](../../../../../../../packages/foundation/text-versioning/CONTRACT.md#owned-data), invariants TV-40, TV-41, bound TV-42, public surface TV-43–45, and the unchanged codec statements TV-1–25.

## Scope

- **In scope:** the store, its tables, migration N, the registry entry, the lockfile.
- **Out of scope:** every consumer change (TP-03, TP-04); the data cutover (TP-05); per-text erasure (DC-66, not built).
- **Investigated source:** `a8bd45047`: DC `src/content/content.ts` (`readTexts`, `chainRows`, `groupChains`, `decodeTarget`, `TextMemo`, `chooseFrame`, `readBases`, `dependentCounts`); SP `src/content/{write,read,erase}.ts`; `tools/db-migrations/src/registry/`.
- **Removed or replaced:** nothing yet. The two content modules go in TP-03 and TP-04, whose read and admission logic moves here nearly unchanged.

## Subtasks

Order: T01 → T02. Shared: migration N, its snapshot, the baseline fixture and the lockfile → T01.

### T01 | Tables, migration N and the database guards | Ready

- **Before `0024` lands:** the schema module, the `./db` entry, the registry entry and the guard and grant SQL as text, with their tests runnable against a locally generated, uncommitted migration.
- **After:** generate migration N on top, append the hand-written SQL and regenerate the baseline fixture.

- **Mechanism:** the store's schema: `src/store/tables.ts`, the `./db` entry, `tools/db-migrations/src/registry/text-versioning.ts`, migration N (generated DDL plus hand-written grants and guard triggers), the schema baseline fixture.
- **Algorithm:** exactly the design's [schema](../../PROPOSAL.md#schema) and [immutability](../../PROPOSAL.md#schema):
  - checks, including the tombstone-aware depth check;
  - composite base key;
  - runtime grants: no DELETE, no TRUNCATE, column UPDATE only;
  - `BEFORE UPDATE` guards that admit only live → erased and a scope's null → set;
  - a `BEFORE INSERT` guard that reads the scope row `FOR SHARE` and admits only erased rows into an erased scope.
- **Tests first:**
  - TV-36, TV-37, TV-38, TV-44.
  - A two-connection test: a live insert racing `eraseScope` without a caller lock either commits first and is erased, or is refused (R3-M3; required before T02 relies on it).
  - The CommonJS `require()` of `./db` (TV-16, review 02 L3).
  - Command: `DB_TEST_ADMIN_URL=… pnpm --filter @offscreen/text-versioning test:integration`.
- **Stop:** a guard that cannot express a transition the design needs; `0024` not yet merged.
- **Gate:** `pnpm check:structure`.

### T02 | The six store operations | Ready after T01

- **Mechanism:** `src/store/` operations and the `./store` entry.
- **Algorithm:** the design's [operations](../../PROPOSAL.md#operations):
  - `putTexts` creates the scope with `on conflict do nothing`, then reads `erased_at` in a new statement;
  - admission counts dependents already added in the batch;
  - erased-scope writes store the encoding name, depth 0, no frame;
  - `readTexts` makes one recursive statement bounded at 33 rows and decodes root first with the 64 MiB memo;
  - `liveTextsByDigest` returns the earliest by `created_at`, then `id`;
  - `eraseScope` is an upsert, then a tombstone of every live text.
- **Tests first:** TV-26–35, TV-40–43; the read statement count (TV-42), counted from the query log. Measure the insert guard's cost on a 1,000-text batch and record it (R3-L4).
- **Disappears:** nothing in this issue.
- **Stop:** an operation that needs a lock of its own beyond the insert guard.
- **Gate:** `pnpm check:structure`.

## Verification plan

- **Acceptance:** all TV suites pass with no todo mark left. A negative: a cross-scope base is refused by the key, not by code.
- **Not assigned here:** consumer suites (joint gate).

## Footprint

| Lines         | Expected added   | Expected removed |
| ------------- | ---------------- | ---------------- |
| Product code  | ~260 TS, ~60 SQL | 0                |
| Tests         | ~450             | 0                |
| Documentation | README section   | 0                |

## Progress

T01 built at `5f4dcfb7a` (TV-37 runtime expectation corrected at `2d94ffbf7`); T02 at `c2ffa19a2`, with test additions at `0e989fc86` and after [built-result review 01](#review). The issue joins the integration branch with its consumers ([joint merge](../EPIC.md#joint-merge-of-tp-03-tp-04-and-tp-05)), because Knip refuses store exports that nothing calls yet.

## Verification record

On disposable PostgreSQL 18.7 (`tp-spec-pg`, started and stopped per run):

| Check                                            | Result                                                                                                                              |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| TV integration (`test:integration`)              | 22 pass, 0 fail, 0 todo                                                                                                             |
| TV unit and public (`test`)                      | 23 pass, 0 fail, 0 todo                                                                                                             |
| `@offscreen/db-migrations` tests, `check:schema` | 27 pass; ok                                                                                                                         |
| TV-42 statement count                            | one statement for 1 id and for 61 ids over a 30-deep chain                                                                          |
| Insert guard cost (R3-L4)                        | `putTexts` of 1,000 texts of ~220 bytes in one transaction: median 63.9 ms with the guard, 62.2 ms without (about 3%, within noise) |
| `pnpm check:structure`                           | FAIL on Knip only: the six store exports have no consumer until TP-03 and TP-04. Everything else passes.                            |

## Review

Built-result review 01 (independent, read-only, 2026-12-20): **APPROVED WITH CONDITIONS**, no Critical or High. Closed: the guard's unchanged-column conjuncts are tested (M), the guard cost is recorded above (M), a tombstone in an erased scope keeps its encoding name and depth 0 (L), `prepareText`'s `RangeError` is tested (L). Accepted: a `clock_timestamp()` tie within one statement falls back to id order, as the design's "then `id`" rule allows; ancestor rows repeat per target in the bounded read, as in Document Collections today. Remaining conditions: join only with the consumers; confirm `0025` is still unclaimed on `main` at the epic's integration; the `(not built)` marks go at TP-06.

## Closure

- **Joint gate:** PASS on 2026-12-20 at `210abb07a`, with no source change since then. The only later commit un-marks the migration-0005 test, which passes 11 of 11 at `ae23810cb`. All suites ran on one disposable PostgreSQL 18.7, one at a time, with 0 failures:
  - TV: unit 24, integration 22;
  - DC: unit 186 (1 todo, DC-49), integration 140 (13 todo in `spec-unbuilt` that predate this epic, plus the migration-0005 test, since built);
  - SP: unit 41 (3 todo), integration 218 (4 todo), durable 5;
  - `tools/db-migrations`: 15 and 27, integration 46.
- **Pre-push:** PASS on `change/tp-05-cutover-migration` at `ae23810cb`.
- **Join:** joins `implementation/text-persistence` with TP-02, TP-03, TP-04 and TP-05 in one `--no-ff` merge.
- **Open epic obligations:** TP-06 reconciliation; owner authorization before any existing database is migrated; DC-66; erasure authority.
