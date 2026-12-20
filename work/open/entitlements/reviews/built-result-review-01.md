# Built-result review 01 | Entitlements daily-step retirement

**Verdict: Approved with conditions.** No Critical or High finding. The conditions (M01 to M03) and L01, L02 are resolved on the branch before it lands; see [Disposition](#disposition).

| Item    | Value                                                                                                                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Role    | Independent built-result reviewer (read-only)                                                                                                                                               |
| Date    | 2026-12-20                                                                                                                                                                                  |
| Branch  | `change/ent-retire-daily-steps` at f7e381a81 (author commits 254ce2d9c, 8a8141b7c; merged with `main` 95c26786b)                                                                            |
| Custody | Taken by the Usage metering coordinator on the owner's authorization of 2026-12-20, after confirming no process or recent write in the worktree and that neither live peer session owned it |
| Lands   | 56 files, +5,880 −843, of which 5,658 lines are the generated `0024_snapshot.json`                                                                                                          |

## Requirements

The retirement traces to D3 in the [Entitlements proposal](../PROPOSAL.md) ("owner decision 2026-12-19"); the owner confirmed on 2026-12-20 that only the daily-step quota mechanism is retired and the Entitlements package, `live_writing`, entitlement state and history are preserved. The maintained specifications agree with D3: the access and entitlements policy and the two experience pages; the Entitlements contract (ENT-3, 4, 5, 8 removed; ENT-1, 2, 6, 10, 14, 17 to 19 rewritten); Usage (USG-51 removed, USG-52 three names); Story Play (SP-35 removed, SP-34, 38, 45, 91, 200 edited); the API (API-42, `daily_steps_used_up` removed from `REFUSAL_STATUS`); web story-play SPW-21; building blocks and risks and debt. No reference to a removed ID remains.

## Completeness

No runtime reference to `daily_steps`, `checkQuota`, `countOperations`, `daily_steps_used_up`, `DEFAULT_DAILY_STEPS`, `daily_limit` or `until` remains in apps, packages, infra or tools, beyond tests asserting the name is refused and migrations 0020 and 0024. Removed: Story Play admission check, refusal code, `Refusal` union member, story view reason, harness helpers and daily-step cases; the API refusal code, `until` and `Retry-After`; web stories and web story-play texts, notices and wire fields; Entitlements' catalog entry, `checkQuota`, the limit in `setFeature` and its record, `FeatureView.limit`, columns and constraint; Usage's `countOperations`, its export and test. Admin, web admin and infra had no daily-step handling.

## Necessity

Nothing beyond the retirement changed except the ENT-9 narrowing (L01).

## Preservation and transition

0024 drops `entitlement_feature.daily_limit`, `entitlement_change.daily_limit` and `previous_limit` and the limit CHECK, and re-adds the feature CHECK as `live_writing` only. Its guard proves every dropped value is null for `live_writing` rows, so no state or history is lost or rewritten; `daily_steps` rows are never deleted, they block the migration. Snapshot `prevId`, journal entry 24, schema baseline fixture and registry identity test agree.

## Findings

- **R-ENT-M01 (Medium).** The guard in `0024_entitlements_retire_daily_steps.sql:1-11` stops this and every later migration on a database holding a daily-step record, and no procedure says what happens then. Correction: count on each environment holding data; name the procedure.
- **R-ENT-M02 (Medium).** `PROPOSAL.md` still stated a per-feature limit at lines 23, 31, 37, 45, 82 and 85, contradicting D3. Correction: edit in place.
- **R-ENT-M03 (Medium).** No test ran 0024 against a database holding entitlement rows; preservation rested on reading the SQL. Correction: migrate to 0023, insert rows, upgrade, assert unchanged; and a refusal case.
- **R-ENT-L01 (Low).** ENT-9 lost "or another feature of the same account" without a trace to D3.
- **R-ENT-L02 (Low).** The Entitlements README listed only migration 0020; the component-requirements epic row still said ENT-REQ-02 "adds USG-51". The Story Play renewal records still describe the quota; they are records.
- **R-ENT-L03 (Low, lead).** `usage_operation_account_idx (account_id, opened_day)` served the retired count; Usage owns it and USG-D02 reworks those tables.
- **Info.** `test/spec/target.ts` `StoryView.next.blocked` omits `writer_busy` (predates the branch); the new admitting test carries an SP-36 tag where SP-34 alone fits; the README maps `setFeature` to `src/features.ts` though it lives in `src/changes.ts` (predates).

## Not reviewed by the reviewer

No tests, lint or gate run; no database queried; the generated SQL against `drizzle-kit generate`; the full snapshot diff; the full integration test diffs; `use-command.ts` and two web test diffs beyond grep; no user journey.

## Disposition

Recorded by the coordinator, 2026-12-20.

| Finding | Disposition                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M01     | Procedure named in the Entitlements README known gaps: the migration refuses and changes nothing; the coordinator stops and brings the owner the records and retention options; no database is reset (owner rule of 2026-12-20). The read-only count on environments holding data is NOT RUN: none was running (only throwaway test containers). It is a precondition of applying 0024 to any such database. |
| M02     | Edited in place.                                                                                                                                                                                                                                                                                                                                                                                             |
| M03     | Added `test/integration/upgrade.integration.ts` with a fixture option to stop at a named migration: an upgrade from 0023 keeps two accounts' `live_writing` states and change records identical (ENT-11, ENT-12); a database with a `daily_steps` row is refused with the guard's message and its rows, columns and ledger (24 entries) are unchanged. PASS.                                                 |
| L01     | Restored, marked by inspection while the catalog holds one feature.                                                                                                                                                                                                                                                                                                                                          |
| L02     | README and epic row edited; renewal records left as records.                                                                                                                                                                                                                                                                                                                                                 |
| L03     | Handed to USG-D02-02 as a lead.                                                                                                                                                                                                                                                                                                                                                                              |
| Info    | Left; the SP-36 tag and README map are corrected when their files are next changed.                                                                                                                                                                                                                                                                                                                          |

Verification on throwaway PostgreSQL 18.7 (removed after): Entitlements integration 11 pass, 0 fail; Usage integration 58 pass, 25 todo, 0 fail; Story Play integration 213 pass, 4 todo, 0 fail. Offline suites of the affected units run in the pre-push hook.
