# USG-D01-02 | Tasks (PROPOSED, no dispatch)

**Prerequisites:** independent readiness and a commission. One executor in the linked worktree. Read only [CHANGE](CHANGE.md) (SOURCE-MAP.md is not needed for this packet), `src/admin.ts` (`ackRefusal`, the `acknowledge_incident` case ~625-667, `custodyCompatible`, `laneExposure`), `src/settlement.ts` (`planNonFinal`, `amountOf`, hold append, release path) and the existing tests named below. Stop if a fact in item 2-4 cannot be read from existing tables without a schema change.

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 predicate | `src/admin.ts`, `test/unit/settlement.test.ts` | `pnpm --filter @offscreen/usage build && pnpm --filter @offscreen/usage test` |
| T02 command facts | `src/admin.ts` | same, plus `tsc` |
| T03 native case | new self-contained `test/integration/released-hold-recovery.integration.ts` only (`test/fixtures/` only if a new fixture file is genuinely needed); `custody.integration.ts` is NOT edited | Source-only until U2-G02; command in [PROOF](PROOF.md#u2-g02-exact-command). Follow the custody conventions: `before` with `connectAdmin`, the `globalThis.fetch` ban, a `provision`ed disposable profile with a fresh world |

**Write paths (all tasks):** `packages/commerce/usage/src/admin.ts`, `packages/commerce/usage/test/unit/settlement.test.ts`, and the new integration file above.

**T01 unit cases (pure `ackRefusal` and the sibling-scan decision):** sibling scan refuses on parse failure, amount, effect ID, `final_charge`, `conflict`; accepts only no-amount, no-effect `partial`/`uncertain`/`known_noncharge`/`verified_pre_send_abort`; a clean no-amount/no-effect `partial`/`uncertain`/`known_noncharge` sibling (as left by another `state_mismatch` incident) does not refuse; scan refuses when the 1000 limit is reached. `ackRefusal` cases: `state_mismatch` with `releasedNoEffect && custodyCompatible` → acknowledged; `releasedNoEffect` false → `custody_incompatible`; custody incompatible → refused; every other reason's outcome unchanged (existing table test stays green); `reported_conflict`, `amount_conflict`, `effect_conflict`, `route_anomaly` on a released attempt → refused.

**T02.** Compute `releasedNoEffect` as in CHANGE items 1-4 (state, release row, sibling scan, `custodyCompatible`) inside the `acknowledge_incident` branch under the existing lock. Extract the sibling-scan decision as a pure function so its edges are unit-tested without PostgreSQL. The decision never inspects other holds or incident counts. Keep `.limit(1000)` refusing at the limit (as `meteringVerified`, `admin.ts:313`). Do not call `laneExposure`.

**T03 native, one self-contained file.** Local helpers only; no hoist from `custody.integration.ts`. Each row asserts `acknowledge_incident` refused with `custody_incompatible` and `resume_lane` returning `unacknowledged_hold`, unless stated (the independent-outstanding-hold rows state their own expectations):
- positive: open, reserve, release; stray no-amount/no-effect observation -> `state_mismatch` hold; `acknowledge_incident` applies; `resume_lane` (separate command, correct `expectedRevision`) succeeds;
- reserved-then-released: a stray on a `reserved` attempt, then release -> acknowledgeable; a stray while still `reserved` -> refused;
- `reported_conflict` incident with no amount and no effect id -> refused by its OWN reason branch of `ackRefusal` (old `settled && custodyCompatible` rule; a released attempt is never settled), regardless of `releasedNoEffect`;
- `state_mismatch` incident whose attempt also has a sibling `conflict` observation (plain row written with a `reported_conflict` hold) -> refused by the sibling scan;
- same-attempt sibling `reported_conflict` or amount-bearing stray -> refuses the otherwise clean `state_mismatch` incident;
- a `reported_conflict` or amount-bearing incident on a DIFFERENT released attempt of the same lane does NOT block acknowledging a clean incident (APPLIED); `resume_lane` still refused `unacknowledged_hold`;
- mixed siblings (a clean partial plus one with an amount) -> refused;
- `final_charge` with a valid amount on released -> refused; a `final_charge` with a null/malformed amount -> refused;
- effect-bearing stray (provider effect id; the attempt's own effect id stays null) -> refused;
- independent outstanding hold, variant A: a second clean stray on the SAME released attempt (with a DISTINCT `evidenceDigest`; a replay is an idempotent no-op under `findObservationId` and creates no second incident) creates a second unacknowledged `state_mismatch` incident; acknowledging the first incident is APPLIED (not refused); `resume_lane` is still refused `unacknowledged_hold`;
- independent outstanding hold, variant B: an unresolved `state_mismatch` incident on a DIFFERENT released attempt of the same lane; acknowledging this attempt's incident is APPLIED; `resume_lane` is still refused `unacknowledged_hold`;
- after variant A or B, acknowledging both incidents (two separate commands) and only then issuing `resume_lane` as its own separate command with the correct `expectedRevision` succeeds; the acknowledgements never resume the lane;
- unresolved exposure on the lane -> `resume_lane` refuses;
- ack of a different incident id or attempt id -> `incident_missing`;
- repeated identical ack: same command id -> `sameCommand`; new command id -> `conflict` with a single `usage_admin_action` row;
- concurrent ack race: two commands, one wins, one `conflict`, exactly one `usage_admin_action` row;
- a stray arriving AFTER the ack creates a new unacknowledged hold, so `resume_lane` still refuses `unacknowledged_hold`;
- assertions on every path: zero dispatch, permit and `usage_attempt` count change across ack and resume; lane revision and mode unchanged by the ack; `resume_lane` is a separate command with the correct `expectedRevision`.
