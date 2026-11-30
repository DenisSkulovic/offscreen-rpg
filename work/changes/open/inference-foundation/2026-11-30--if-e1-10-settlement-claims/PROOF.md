# IF-E1-10 | assigned proof

Checkpoint, not accepted. T01 and T02 source are present. `pnpm exec tsc --noEmit` in `@offscreen/usage-custody` PASS before this checkpoint. The assigned package suite is NOT RUN for acceptance. The last built fixture run of `settlement.test.js` and `generation-claims.test.js` was 21 pass / 2 fail: missing metering did not return `uncertain`, and a conflicting settled receipt did not return `conflict`. Those two failures are in the in-memory transaction double, not a confirmed product contradiction. SQL uniqueness, rollback, and lost-ack proof remain IF-E1-16 and NOT RUN. No provider call. This Change is not joined.

T03 receipt and arithmetic tests; SQL 16 checks actual exclusive constraint, concurrent claim and settlement, rollback and duplicate/lost ACK. No provider. Reconciliation consumes only existing claim in 11.
