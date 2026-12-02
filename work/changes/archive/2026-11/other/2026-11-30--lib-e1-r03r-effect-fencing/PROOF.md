# LIB-E1-R03R | proof

Baseline `f515950cc`. Source SHA: parent of the archive commit on `change/lib-e1-r03r-effect-fencing`.

| Check | Result |
| --- | --- |
| `pnpm --filter @offscreen/library test` | PASS 248/248 (224 at R02R) |
| `pnpm --filter @offscreen/library typecheck` | PASS |

**Delivered**
- T01: pure `assertCurrentAttempt(slot, ExpectedAttempt{permitId,attemptNumber,executorId?})`; `quarantineEffectSlot(slot, expected)` is the single fencing implementation. Opening, reference and passage return/quarantine/settle helpers and workbench return/quarantine carry the issued permit, attempt number and executor and compare to the exact latest attempt under the receipt lock before any state change. Workbench settle validates exact current attempt (permit, attempt, executor, returned reference) before the stage-not-open quarantine branch. A settle with no attempt on the slot now refuses (`conflict`/`not-eligible`) instead of quarantining.
- T02: pure `decideAbandonEligibility`; `abandonMutation` accepts pending OR quarantined receipts only when custody scope matches, operation phase is exactly `terminated`, stage open with the exact pending pointer, and digest matches key, stored digest and recomputed canonical bytes. Slot disposition set to `abandoned` via `abandonEffectSlot`; only the matching pointer cleared and stage set abandoned in one transaction; attempt history, charges and holder state retained; no origin call, no active restoration.

**Runtime-proven (pure):** stale attempt-1 quarantine/return/settle after attempt 2 throws `conflict`, slot byte-identical, attempt 2 still authorizes origin, stale permit and wrong executor refused; abandonment eligibility matrix (pending/quarantined allowed; applied/refused/discarded refused; running/admitting/result-ready/published refused; pointer/stage/digest mismatch refused).

**Recorded limitations / planner confirmation**
- Guard-before-mutation ordering in publication/reference-releases/workbench and the abandonment transaction are source-structure tests only. NOT RUN: real SQL concurrency (stale callback vs attempt two, abandonment authority, atomic pointer clear) -> LIB-E1-12.
- The `library_mutation_status` CHECK has no `abandoned` value; the abandoned disposition is stored in the permitState slot and `HeldReceipt.disposition`, so the row status column stays `pending`/`quarantined` after abandonment. Planner to confirm or order a schema change.
- Native NOT RUN.
