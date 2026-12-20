# Plan review 01 | TP-E1 construction plan and TP-01 built diff

The integrator records the read-only reviewer's report here unchanged.

**Target:** TP-E1 (EPIC and TP-01..TP-06 ISSUE.md) and TP-01's built diff (`dd88e7c95`).
**Repository and branch:** /home/dskul/projects/offscreen-rpg-text-persistence, `design/text-persistence`.
**Candidate SHA:** 71d2c3ead.
**Baseline:** work/open/text-persistence/PROPOSAL.md revision 5.
**Role:** independent plan reviewer, read-only.
**Date:** 2026-12-20.

**Authority:** The plan is Proposed and not selected. Only TP-01 is owner-selected ("proceed with TP-01"). This review grants no selection and no permission.

## Inspected

- EPIC.md and all six ISSUE.md files.
- PROPOSAL.md schema, operations, migration and delta sections: lines 100-155 and 224-253. Other sections were not read.
- `packages/foundation/text-versioning/CONTRACT.md`, TV-26..45 (grep).
- `packages/foundation/text-versioning/test/integration/store.integration.mjs`, the head and TV-36..38.
- The SP-204 cases in story-play `erasure.integration.ts`.
- The DC-67/69 test in `spec-collections.integration.ts`.

## Limits and NOT REVIEWED

- Nothing was executed, and read-only reading does not prove runtime behavior.
- NOT REVIEWED:
  - the DC, SP and architecture documentation diffs, and `docs/system/data-integrity.md`;
  - the owned-data SP test;
  - the TV unit and surface tests;
  - TV-28, TV-27 and TV-39 test mapping;
  - whether Entitlements `0024` or the Usage migrations exist on `main`;
  - the actual tables and drizzle snapshot layout;
  - the "81 references in 9 files" figure.
- The 15-call budget bounded this review.

## Checks 1-9

| #   | Check                        | Result      | Evidence                                                                                                                     |
| --- | ---------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1   | Authority and baseline       | PASS        | The design is baselined. TP-01 writes the requirements first.                                                                |
| 2   | Source truth                 | PARTIAL     | TV-36 test contradicts the guard design (P1-H1).                                                                             |
| 3   | Necessity and decisions      | FAIL        | The cutover DDL and data ordering are unstated (P1-H2).                                                                      |
| 4   | Subtask simulation           | FAIL        | TP-03 T01 and TP-04 T01 cannot stand alone (P1-H3).                                                                          |
| 5   | First start                  | PASS        | After TP-01 is accepted, TP-02 T01 is startable up to the generated files.                                                   |
| 6   | Dependency fit               | PASS        | Provider-first order. Unresolved: P1-M5.                                                                                     |
| 7   | Dependencies and concurrency | PASS with M | TP-03 ∥ TP-04 is genuinely disjoint. Joint mechanics are thin (P1-M4).                                                       |
| 8   | Verification                 | FAIL        | Spec tests fail for the wrong reason or have no body (P1-M1, P1-M2). The design's reconciliation command is unowned (P1-M6). |
| 9   | Cost and closure             | PASS        | Six issues is proportionate. Closure and Git target are stated.                                                              |
| 10  | Presentation                 | PASS        | No correction layers found.                                                                                                  |

## Answers to the specific questions

### (1) Migration split, N then N+1 with guards in force

**Sound in principle.** I found no step blocked by the guards.

- A single `INSERT … SELECT` with final base and erased state is admitted. The base foreign key is a non-deferrable referential constraint, checked at statement end, so delta-before-base order inside one statement is safe.
- Scope marks go from null to set, which the scope guard admits.
- The step 6 assertions and step 7 operations touch only unguarded tables or are DDL: retargeting foreign keys, dropping columns, dropping tables, and backfilling `story_id` and `body_text_id`. The guards fire on row changes to `text_scope` and `stored_text` only.
- The split proves the store before the cutover. The cost is a second regeneration against Entitlements and Usage numbering. That cost is acceptable.

It is not fully specified, and what it leaves open is where the migration can fail:

- **Insert guard wording.** Is an erased row admitted into a scope not yet marked? The design says "admits only an erased row into a scope whose erased_at is set", which can be read as stricter than "refuses live rows in an erased scope". T01 must fix the order (mark the scope first, or admit erased rows into live scopes). The reconstruction test with an erased story would catch it, but the algorithm should say it.
- **Id map.** The temporary DC id map must exist before the `INSERT … SELECT`, so the remapped bases resolve in that statement.
- **`created_at`.** `created_at` must be copied. TV-33 (earliest first) and TV-26 (creation immutable) depend on it. TP-05 is silent.
- **Legacy tombstone shape.** Legacy erased `story_text` rows must satisfy N's tombstone-aware checks (depth, chain bytes, base). This is unverified.
- **Per-row guard cost.** The insert guard takes `FOR SHARE` per row, so the copy pays one scope-row lock per inserted row. TP-02 measures this on a 1,000-text batch only. Say so for the bulk copy.

### (2) TP-03/04/05 readiness and joint mechanics

See P1-H3 (TP-03 and TP-04 subtask order), P1-H2 (TP-05 T01) and P1-M4 (joint mechanics).

### (3) TP-01 statements and tests

See P1-H1, P1-M1, P1-M2.

- Statements are mostly traceable and singular. TV-26 and TV-37 overlap on immutability, TV-37 and TV-40 on "no revival", and TV-36 and TV-41 on "no cross-scope reference". These are Low duplication.
- I saw no meaning change beyond the baseline in the statements I read.

### (4) Coordination with Entitlements `0024` and Usage

Recorded in the EPIC dependencies: P1-L1.

### (5) Permissions

**PASS.**

- The plan authorizes only disposable provider-free PostgreSQL.
- It states that existing databases are never inspected, migrated or reset.
- The TP-05 preflight is built but never run against an existing database.
- No deployment and no paid calls appear anywhere in the plan.
- The `dev:play` journey is limited to a fresh disposable stack. Confirm that `dev:play` cannot attach to an existing Compose database (P1-L2).

## Findings

**P1-H1 | High | TP-01 / TP-02 | TV-36 test cannot pass on a correct build.**

- Evidence: `store.integration.mjs` line 296 expects `23503` from `UPDATE stored_text SET base_id = …` as the runtime role.
- Consequence: the guard trigger is `BEFORE UPDATE` and admits only live→erased, so it raises `P0001` before the foreign key (an after-trigger) is checked. A correct TP-02 fails its own spec test, and the developer will be tempted to weaken a guard.
- Correction: assert TV-36 through an `INSERT` of a delta whose base is in another scope (`23503`). Assert the `UPDATE` form as `P0001` under TV-37.
- Closure: the revised test in TP-01.

**P1-H2 | High | TP-05 T01 | The cutover DDL and data ordering is unstated.**

- Evidence: TP-03 requires `story_id NOT NULL` and composite foreign keys. TP-05 says only "generated from the combined schema, plus hand-written data steps".
- Consequence: a drizzle-generated `ADD COLUMN story_id NOT NULL` fails on populated rows.
- The design requires scope consistency assertions before the composite foreign keys are added.
- Correction: state the order in T01. Add columns nullable, backfill down the chain, run the assertions, `SET NOT NULL`, add the composite foreign keys (validated), then drop the old foreign keys, columns and tables. State that the generated file is reordered by hand, and that the regeneration rule with Entitlements and Usage preserves the hand-written section. Name the six points above (insert guard order, id map, `created_at`, tombstone shape, per-row cost).
- Closure: those lines are in TP-05 T01.

**P1-H3 | High | TP-03 T01, TP-04 T01 | Subtask order leaves the build incoherent.**

- Evidence:
  - TP-03 T01 puts `(story_id, …_text_id) → stored_text` on the text columns, and T02 then moves the writes to the store.
  - TP-04 T01 re-keys `body_text_id` and the search keys, and T02 moves the writes.
- Consequence: after T01 every write still goes to `story_text` or `collection_content`, so inserts violate the new keys and the suites are red. T01's own SP-205 and DC-67 tests need rows that only T02 writes. This splits one mechanism by step.
- Correction:
  - TP-03: T01 carries `story_id` and the step/attempt composite keys only. The text-column composite keys move into T02 with the writes.
  - TP-04: merge T01 and T02, or move the keys into T02.
- Closure: revised subtask text, each subtask leaving its suites runnable.

**P1-M1 | Medium | TP-01 | Spec tests fail for the wrong reason.**

- Evidence: every store test, including TV-37 and TV-38, first calls `put()`, which dynamically imports the unresolved `./store`. The recorded failure is "./store not exported" for 14 tests.
- Consequence: the guard and grant statements (TV-37, TV-38) are not shown to fail because the triggers and grants are absent.
- Correction: make guard and grant tests raw SQL against provisioned tables. Alternatively, record in TP-01 that the failure reason is the missing relation.
- TV-37's "writer that holds no lock" has no TP-01 test; it appears only in TP-02's tests-first list. Add it as a todo spec.

**P1-M2 | Medium | TP-01 | A not-built statement has a bodiless test.**

- Evidence: the second SP-204 case in `erasure.integration.ts` (line 285) is a `todo` with no body.
- Consequence: it can never fail or pass. TP-03's acceptance ("no todo mark for SP-204") cannot be demonstrated.
- Correction: build the harness hook or write the case. Otherwise record the gap explicitly in TP-03.

**P1-M3 | Medium | TP-05 | TP-05 T02 abort-test coverage.** Abort tests cover each stop case and each assertion family. Add the guard-ordering case from P1-H2 to the reconstruction seed: an erased story with texts, and one with no texts.

**P1-M4 | Medium | EPIC, TP-03/04/05 | Joint merge mechanics are thin.** Specify:

- the topology: the TP-05 branch is cut from the integration branch, merges `change/tp-03` and `change/tp-04` with `--no-ff`, and then merges back as one unit;
- that defects found at the joint gate are fixed on the TP-03 or TP-04 branch and re-merged, not on the TP-05 branch;
- that TP-03 and TP-04 each get a separate code review, with their locally generated migrations never committed;
- that the TP-03 and TP-04 acceptance statements are accepted only after the joint gate.

**P1-M5 | Medium | TP-02 T01 | "Ready" while "Blocked on `0024`".**

- T01's tests need migration N, which needs `0024`.
- State the predecessor postcondition: `0024` merged from `main` into the integration branch.
- Say whether it is on `main` today; I could not verify that.
- Say what T01 can do before then: schema code, and the SQL as text.

**P1-M6 | Medium | Plan | The design's reconciliation command has no owner.**

- Evidence: PROPOSAL line 251 and its risks section require "a read-only reconciliation command [that] decodes and digest-checks every stored text".
- TP-05 T03 is a different tool: a pre-apply preflight of the stop checks.
- Consequence: the owner has no way to check a migrated database. This is an unowned obligation.
- Correction: add it to TP-05 as T04, or fold it into T03, with a test on disposable databases.

**P1-L1 | Low | EPIC | Usage coordination is a claim, not a record.** Cite where the 2026-12-20 agreement with the Usage session is recorded. Whether USG-D02-02 touches `story_model_call` columns is unknown. The EPIC asserts "no column changes" for USG-D02-03.

**P1-L2 | Low | EPIC | Confirm the `dev:play` fresh-stack guard.** Confirm that `dev:play` creates its own stack and cannot attach to an existing Compose database.

## Per-issue readiness

| Issue | Verdict                      | Condition                                                                                        |
| ----- | ---------------------------- | ------------------------------------------------------------------------------------------------ |
| TP-01 | **Not ready for acceptance** | Fix P1-H1, then P1-M1 and P1-M2 (or record them as accepted gaps).                               |
| TP-02 | **Not ready**                | Needs the fixed TV-36 test (P1-H1) and the `0024` postcondition (P1-M5). T02 is Ready after T01. |
| TP-03 | **Not ready**                | P1-H3 (T01 and T02 split) and P1-M2.                                                             |
| TP-04 | **Not ready**                | P1-H3.                                                                                           |
| TP-05 | **Not ready**                | P1-H2, P1-M3, P1-M6. T02 and T03 follow T01.                                                     |
| TP-06 | **Ready**                    | After TP-05 joins. No findings.                                                                  |

## Closure criteria for blocking findings

- **P1-H1:** the TV-36 and TV-37 tests in TP-01 assert the right SQLSTATE per path, and a re-read shows no test that a correct build must fail.
- **P1-H2:** the TP-05 T01 algorithm states the nullable-add, backfill, assert, `SET NOT NULL`, add-foreign-key order, and the guard, id map, `created_at` and tombstone points.
- **P1-H3:** TP-03 T01 and TP-04 T01/T02 are revised so each subtask ends with its own suites runnable, and the text-column keys land together with the writes.

## Overall verdict

**REVISE.** Not approved to select.

- The migration-split refinement (question 1) is sound and may stay.
- Three High findings (P1-H1, P1-H2, P1-H3) must close first. They are small, local edits to TP-01's tests and to the TP-03, TP-04 and TP-05 issue records.
- After the High findings close, a confirmation pass by the reviewer is enough.
- **First start once approved:** branch check, then TP-02 T01 (the schema code, up to the generated files). It waits on `0024` being on the integration branch.
