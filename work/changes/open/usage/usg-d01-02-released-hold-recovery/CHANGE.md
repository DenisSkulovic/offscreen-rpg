# USG-D01-02 | Finite recovery for a released attempt's stray no-effect observation (Medium-1)

**State:** PROPOSED, readiness pending. Not commissioned. Standalone corrective Change on `change/usg-d01-02-released-hold-recovery` from `main` `3f698d4ef`. Owner: USG-D01 corrective under USG-R01-H02, from the recorded finding in [Usage README](../../../designs/open/usage/README.md) (Medium-1 and the 2026-12-05 G04 disposition). Join target and main integration are owner boundaries.

**Defect.** A stray authenticated `known_noncharge`, `partial` or `uncertain` observation on a `released` attempt, with no provider effect ID and no amount, creates a `state_mismatch` hold (`packages/commerce/usage/src/settlement.ts:290-295`, `planNonFinal`; applied at `:765-776`). `ackRefusal` (`src/admin.ts:166-169`) requires `settled && custodyCompatible`, and a released attempt is never `settled`. The `acknowledge_incident` command therefore refuses (`custody_incompatible`), `resumeLane` refuses `unacknowledged_hold` (`:687-695`), and the lane cannot recover. No money moves and no custody is lost, but the finite-recovery test (E1-DRAFT.md:306) is unmet.

**Correction (smallest).** Extend only `state_mismatch` in `ackRefusal` by one new input fact, `releasedNoEffect: boolean`, computed in the `acknowledge_incident` case from authoritative stored state and verified resolution evidence, true only when **all** hold:
1. `context.attempt.state === 'released'`;
2. the attempt has no stored provider effect ID, no recorded charge or actual amount, and `laneExposure`-style unresolved liability for this attempt is false (no pending or unresolved exposure);
3. the incident's own evidence carries no amount and no provider effect ID (the same extractors `settlement.ts` uses: `amountOf`, the effect-ID reader);
4. the immutable release observation for this attempt exists in the ledger (the verified resolution evidence) and is consistent with state `released`;
5. `custodyCompatible(context)` still holds (identity and approved route).

`ackRefusal` for `state_mismatch` becomes: `settled && custodyCompatible` **or** `releasedNoEffect && custodyCompatible`; otherwise `custody_incompatible`. All other reasons are unchanged. `reported_conflict` stays refused (it records contradictory evidence), `effect_conflict`, `route_anomaly`, `amount_conflict` unchanged. A `state_mismatch` on `reserved`, on any attempt with an amount or effect ID, or with any unresolved fact stays refused.

**Separation preserved.** Acknowledgement appends the same `usageAdminAction` row and changes no expense, revision or mode. It never resumes the lane. `resume_lane` still needs its own command, revision match, no unresolved effect, route approval, platform policy and headroom. The existing competing-acknowledgement conflict check is unchanged.

**Scale.** One executor, 3 tasks, paths only under `packages/commerce/usage/`: `src/admin.ts`, `test/unit/settlement.test.ts`, one new focused PostgreSQL case in `test/integration/`. No migration, no schema change, no export change, no dependency, no real lane, no funded operation. The G03 programme is **not** repeated: unit predicate tests plus one focused native case.

[Tasks](TASKS.md), [proof](PROOF.md).
