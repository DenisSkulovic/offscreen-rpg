# USG-D01-02 | Tasks (PROPOSED, no dispatch)

**Prerequisites:** independent readiness and a commission. One executor in the linked worktree. Read only [CHANGE](CHANGE.md), `src/admin.ts` (`ackRefusal`, the `acknowledge_incident` case ~625-667, `custodyCompatible`, `laneExposure`), `src/settlement.ts` (`planNonFinal`, `amountOf`, hold append, release path) and the existing tests named below. Stop if a fact in item 2-4 cannot be read from existing tables without a schema change.

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 predicate | `src/admin.ts`, `test/unit/settlement.test.ts` | `pnpm --filter @offscreen/usage build && pnpm --filter @offscreen/usage test` |
| T02 command facts | `src/admin.ts` | same, plus `tsc` |
| T03 native case | new `test/integration/released-hold-recovery.integration.ts` | `pnpm --filter @offscreen/usage test:integration -- <this file>`; owned disposable PostgreSQL only, authority separate |

**T01 unit cases (pure `ackRefusal`):** `state_mismatch` with `releasedNoEffect && custodyCompatible` → acknowledged; `releasedNoEffect` false → `custody_incompatible`; custody incompatible → refused; every other reason's outcome unchanged (existing table test stays green); `reported_conflict`, `amount_conflict`, `effect_conflict`, `route_anomaly` on a released attempt → refused.

**T02.** Compute `releasedNoEffect` as in CHANGE items 1-4 inside the `acknowledge_incident` branch, from the transaction's stored state, never from the command payload.

**T03 native, one file, focused:**
- positive: open, reserve, release; stray no-amount/no-effect observation → `state_mismatch` hold; `acknowledge_incident` applies; `resume_lane` (separate command) succeeds; zero provider dispatch counted;
- competing acknowledgement of the same incident → `conflict`, one action row;
- invalid evidence: observation with an amount, or with a provider effect ID, or on a `reserved` attempt → acknowledge refused, `resume_lane` refuses `unacknowledged_hold`;
- contradictory/unresolved: `reported_conflict`, or an attempt with unresolved exposure → refused;
- acknowledgement alone never resumes the lane (lane stays held until `resume_lane`);
- zero-dispatch: no send/dispatch row is created by acknowledge or resume.
