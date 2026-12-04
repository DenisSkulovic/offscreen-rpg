# USG-D01-02 | Tasks (PROPOSED, no dispatch)

**Prerequisites:** independent readiness and a commission. One executor in the linked worktree. Read only [CHANGE](CHANGE.md), `src/admin.ts` (`ackRefusal`, the `acknowledge_incident` case ~625-667, `custodyCompatible`, `laneExposure`), `src/settlement.ts` (`planNonFinal`, `amountOf`, hold append, release path) and the existing tests named below. Stop if a fact in item 2-4 cannot be read from existing tables without a schema change.

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 predicate | `src/admin.ts`, `test/unit/settlement.test.ts` | `pnpm --filter @offscreen/usage build && pnpm --filter @offscreen/usage test` |
| T02 command facts | `src/admin.ts` | same, plus `tsc` |
| T03 native case | new `test/integration/released-hold-recovery.integration.ts`; new shared `test/fixtures/` helper module; `test/integration/custody.integration.ts` (import only, no behavior change) | `pnpm --filter @offscreen/usage build` then `node --test dist/test/integration/released-hold-recovery.integration.js` (the package script runs every integration file); owned disposable PostgreSQL only, authority separate. Follow the custody conventions: `before` with `connectAdmin`, the `globalThis.fetch` ban, a `provision`ed disposable profile with a fresh world |

**T01 unit cases (pure `ackRefusal` and the sibling-scan decision):** sibling scan refuses on parse failure, amount, effect ID, `final_charge`, `conflict`; accepts only no-amount, no-effect `partial`/`uncertain`/`known_noncharge`/`verified_pre_send_abort`. `ackRefusal` cases: `state_mismatch` with `releasedNoEffect && custodyCompatible` → acknowledged; `releasedNoEffect` false → `custody_incompatible`; custody incompatible → refused; every other reason's outcome unchanged (existing table test stays green); `reported_conflict`, `amount_conflict`, `effect_conflict`, `route_anomaly` on a released attempt → refused.

**T02.** Compute `releasedNoEffect` as in CHANGE items 1-4 inside the `acknowledge_incident` branch under the existing lock. Extract the sibling-scan decision as a pure function so its edges are unit-tested without PostgreSQL. Do not call `laneExposure`.

**T03 native, one file, focused:**
- positive: open, reserve, release; stray no-amount/no-effect observation → `state_mismatch` hold; `acknowledge_incident` applies; `resume_lane` (separate command) succeeds; zero provider dispatch counted;
- competing acknowledgement of the same incident → `conflict`, one action row;
- invalid evidence: a stray carrying an amount, or a provider effect ID (attempt's own effect ID stays null), or a `final_charge` with a null/malformed amount on a released attempt, or a stray while the attempt is still `reserved` → acknowledge refused, `resume_lane` refuses `unacknowledged_hold`;
- contradictory/unresolved: `reported_conflict`, or an attempt with unresolved exposure → refused;
- acknowledgement alone never resumes the lane: assert the lane revision, mode and expense rows are unchanged by the acknowledgement, and `resume_lane` is a separate command with the correct `expectedRevision`;
- reserved-then-released: a stray on a `reserved` attempt, then release → acknowledgeable;
- zero-dispatch: `usage_attempt` counts and the dispatch/permit tables are unchanged after acknowledge and resume.
