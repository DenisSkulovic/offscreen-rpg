# USG-SIMP-03 | Simplify Usage E1 transactions, release, close and operator commands

**State:** Done at source scope (2026-12-10). Candidate `176ac58aa`; independent built-result review ACCEPTED, no Critical or High, no corrective iteration ([review](REVIEW.md)); squash-joined to `main` at `81972e460` ([archive ledger](../../README.md)).
**Kind:** implementation correction (simplification), compact direct route.
**Approval and owner:** ChatGPT commission of 2026-12-10 ("Usage | Priority change: simplification before completeness", T01–T04), following the owner's priority decision to simplify before completing (see the [session entry](../../../../../sessions/entries/2026-12-10/usage--usg-simp-03-priority-change--a3c81e5f07d94b6c9e2d4f18b6a07c51.md)).
**Requirements:** the [Usage requirement set](../../../../../../packages/commerce/usage/REQUIREMENTS.md), unchanged. No persisted schema, migration, grant, public contract or E2 change.
**Integration:** `main`, from `9532c743442cf44a1e0e8dd57d4d655a760731ed`, merged with current `main` before the squash join (MON-CMD-01 and DC-SIMP-01 drift; no Usage file or quality-control overlap). Branch `change/usg-simp-03-e1-simplification`.

## Outcome

**T01 — transaction ownership.**

- `runTransaction` and its result types now live only in `src/composition/finance.ts`, beside `financeTransaction` and `committedValue`.
- `settlement.ts` no longer defines `runTransaction` or re-exports `denied`, `Rollback`, `CommitUnknown`, `Conflict` and `Refusal`.
- `admin.ts`, `account-administration.ts` and the account-administration native test now import these from the finance module.
- `executeAdminCommand` no longer calls `lockFinance` itself: `financeTransaction` already takes the lock before the body runs. The second call was a re-entrant no-op on the same session.
- Lock, timeouts, rollback, conflict and commit-unknown classification are unchanged.

**T02 — one release write.**

- `settlement.ts` `recordRelease(tx, observation, now)` holds the one copy of the mechanical sequence:
  1. Insert the `release_reserved` observation.
  2. Conditionally move the attempt from `reserved` to `released`, pointing at that observation.
  3. If the attempt was not reserved, roll back as a conflict.
- Callers keep their own logic:
  - `operations.ts` `releaseReservedAttempt` builds the runtime release evidence and digest (owner release and close).
  - `applyObservation`'s `release_reserved` branch keeps its own state and evidence checks, digest replay and `finish` result.
- `applyObservation`'s branch now inserts directly. Its old path re-checked the digest inside `appendObservation`, which the function had already looked up, so the stored rows are identical.

**T03 — binding and close.**

- `releaseReservedAttempt` and `closeIn` validate the operation binding with the shared `operationBindingSchema`; the last two inline copies are gone (USG-SIMP-02 L01).
- `closeIn` now queries the operation's reserved attempts directly, ordered by ordinal. Before, it loaded the 1,000-row general `listAttempts` inventory and filtered it.
- Close replay, the released count, the close digest as release evidence, and the untouched committed and uncertain attempts are unchanged.

**T04 — operator command shape.**

- `executeAdminCommand` now keeps only the shared steps: parse, digest, transaction, sampled time, replay or conflict, and operator authorization.
- `applyCommand` resolves the lane once, refusing `lane_missing` for every kind except `create_lane`, and dispatches through an explicit exhaustive switch.
- Eight named functions hold the bodies, unchanged in their checks and writes: `createLane`, `configureLane`, `createAccount`, `controlAccount`, `publishPolicy`, `reconcileAttempt`, `acknowledgeIncident`, `resumeLane`.
- `acknowledgeIncident` reads its hold through `unacknowledgedHoldReason` and its released-no-effect proof through `releasedNoEffectProof`.
- `configureLane` and `resumeLane` share `updateLaneAtRevision`, the conditional lane update.
- The `applied` and `refuse` closures became module functions. The receipt's digest and time travel together as `ActionStamp`.
- Removed: the three repeated `lane === undefined` checks inside the bodies, now covered by the one lookup; and the dead `cmd.kind !== 'create_lane'` test, since `create_lane` has no lane ID.
- Refusal order, receipts, replay and financial behavior are unchanged.

**Removed duplication:**

- the second transaction-runner definition site and its re-export layer;
- one of two release-write copies;
- two inline binding schemas;
- the redundant lock call;
- three lane-presence checks;
- one of two conditional lane-update copies.

No files were added or removed.

## Footprint and structure

| Measure (against `9532c7434`)        | Before                                    | After                                                                       |
| ------------------------------------ | ----------------------------------------- | --------------------------------------------------------------------------- |
| Usage `src` TypeScript lines         | 8,405                                     | 8,501 (+96: `admin.ts` +94, finance +13, operations −5, settlement −6)      |
| Usage `test` TypeScript lines        | 15,184                                    | 15,185                                                                      |
| `executeAdminCommand`                | 441 lines; transaction body complexity 68 | 43 lines; largest command 55 lines (`resumeLane`), `acknowledgeIncident` 48 |
| `admin.ts` suppressed violations     | complexity 3, max-lines-per-function 2    | complexity 2, max-lines-per-function 0 (baseline pruned)                    |
| `applyObservation`                   | 175 lines, complexity 34                  | 163 lines, complexity 33                                                    |
| `releaseReservedAttempt` / `closeIn` | 59 / 61 lines                             | 48 / 66 lines                                                               |

`admin.ts` grows because eight bodies became functions, each with a signature and one-line description. That is the cost of no longer having one 441-line function. `closeIn` grows by the direct reserved-attempt query.

## Proof

| Check                                        | Result                                                                                                                                                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Usage unit                                   | PASS 101/101                                                                                                                                                                                                                                                 |
| Usage native, whole suite                    | PASS 132/132 on an owned loopback PostgreSQL 18.7 container (2 CPU, 2 GiB), removed afterwards. Covers custody (release, close, races, ambiguous commit), released-hold `state_mismatch` acknowledgement, resume, configure, replay and lost-COMMIT readback |
| Typecheck of Usage and every dependent       | PASS 31/31                                                                                                                                                                                                                                                   |
| `check:structure` (with `--prune`)           | PASS                                                                                                                                                                                                                                                         |
| PostgreSQL 17 native, Story Play, Admin, API | NOT RUN                                                                                                                                                                                                                                                      |

`test/integration/custody.integration.ts:1436` has an unused `_why` lint error that is already on `main`; it is untouched here.

## Held

Review observations (nonblocking): `recordRelease` accepts the general observation insert type, and both trusted callers build the correct release observation; `applyObservation` remains long, further simplification deferred.

Out of scope and kept as recorded gaps: `applyObservation` remains long; the recovery gaps, `listAttempts` bound and other items under the Usage README's known gaps; and every E2 requirement.
