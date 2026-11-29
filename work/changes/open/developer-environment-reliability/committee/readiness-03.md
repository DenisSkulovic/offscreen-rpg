# DER-E1 | Independent residual H03 confirmation (pass 03)

**Provenance:** independent reviewer verdict supplied by the owner, 2026-11-29; retained below with Markdown formatting. The reviewer bound the verdict to main `401316275c5f4641bbd5448cd7f4f903c8acd3c6`. Custodian preparation checked main `fb59967dba40419d68722f4c227ed52acf0eb8bd`: one intervening unrelated API Foundation planning commit, no DER packet or driver drift. The local implementation target remains owner-reported and must be verified locally. No new independent review is claimed by the planner.

## Delivered verdict

DER-E1-IR-H03 residual confirmation: DER-E1-03 is READY, bound to main 401316275c5f4641bbd5448cd7f4f903c8acd3c6. H03 is closed and nothing blocks. I read the code and packet only, ran nothing, and made no changes.

### What the verdict is bound to

- Packet: the 03 packet tree is 821e5ca49….
- Driver: apps/agent-worker/test/qualification.mjs is blob e9137b751….
- Branch drift: runStage and completenessOracle have no diff between main and 9438310f7. The 02 join changed that file only in the artifact keys and the image fence. The gate location is unaffected.

### What I checked against the actual code

1. The gap exists today.
   - completenessOracle (qualification.mjs:548) skips the stage-evidence check for cases with usesEvents:false.
   - shutdown, privacy and cleanup all return usesEvents:false (lines 1115, 1125, 1140).
   - In runStage, a thrown finalize observe sets evidence.ok=false and halt=true. The receipt is then built from three PASS cases and overall comes out PASS. This is the residual H03.
2. The gate goes in the right place.
   - The gate belongs between line 754 (end of the window-exhausted handling) and line 756 (const stageEnd).
   - evidence is final at that point: finalize never runs stageEvidence, so only the final observation or the window can set it false.
   - attempt is in scope. Finalize has no fallback repeat, so attempt is 1 and equals latest.get('finalize').
3. The existing consumer already fails the cases.
   - The invalidate check at line 552 has no usesEvents condition. A record with stage:'finalize' and the current attempt turns all three finalize PASS cases into FAIL with late-event-invalidated, not NOT RUN.
   - Overall then comes out FAIL in both the oracle and the receipt. Finalize holds its three cases at the packet's anchor.
   - The invalidate record has the same shape the driver already writes at line 816. The journal reader has no record-type whitelist.
4. Journal persistence fails closed.
   - appendRecords goes through appendJournal, which writes, fsyncs and poisons the handle on any error.
   - A throw propagates out of runStage before stage-end is appended and before ctx.recs() and buildReceipt are reached.
   - No receipt is written. The journal is left with a begin and no end, which the oracle reports as truncated-stage and verifyPrefix refuses to resume (stage-uncertain-start).
5. A valid final observation adds no record. Case IDs, fallback semantics and the 20-minute window logic are untouched.
6. The test anchors are real and the discriminator can fail.
   - makeWorld (64), campaign (190), records (198) and the happy-path test (203) all exist.
   - The specified wrapper of w.adapters.observe for finalize and after exercises the real path.
   - The assertions require a durable invalidate before stage-end and overall FAIL in the written receipt. They fail if the gate is removed, because without it the receipt is PASS.
   - The separate append-failure case covers the no-receipt rule.

### Findings

- Critical and High: none.
- Low:
  - The anchor line numbers in TASKS and SOURCE-MAP are stale. Today the gate point is qualification.mjs:754–756, completenessOracle is 513–566, and the invalidate check is 552. The packet cites 747–767 and 537–555, and the cited regions still contain the right code. The T03 worker should anchor by symbol.
  - The discriminator wording says the original typed failure reason is preserved. In code it appears as final-observation-unavailable:<code>. This is a naming nit, not a gap.

Unchanged: readiness pass 02 conclusions for H01, H02, H04 and 02. 01, 02 and 04 are source-integrated at 9438310f7. 03's prerequisites are therefore met, but dispatch still needs an explicit commission. Native qualification still needs owner authorization.

This confirmation is not persisted anywhere. Writing it to committee/readiness-03.md and updating the group register is a main-checkout write, so I left it for the custodian.

## Persistence boundary

The preceding text records the delivered review at the time it was issued. This file is the custodian handoff for persistence, not evidence that the review has already been committed. Low findings belong to the existing 03 driver/test owners at implementation; no additional review cycle. Retain pass 01 and pass 02, all existing proof/permission gates and the historical failed campaign. Native tests remain NOT RUN.
