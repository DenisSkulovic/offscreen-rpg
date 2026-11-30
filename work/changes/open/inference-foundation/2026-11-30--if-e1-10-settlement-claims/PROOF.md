# IF-E1-10 | assigned proof

Checkpoint, not accepted. `pnpm exec turbo run build --filter=@offscreen/story-engine... --filter=@offscreen/usage-custody... && pnpm --filter @offscreen/usage-custody test` → 74 pass / 0 fail. A negative reserved-money delta now uses subtraction, so settlement no longer treats a release as overflow. The known-valid port fixture replays an already settled receipt; a first `finishAttempt` that releases outstanding reserved money is not covered by that fixture. SQL uniqueness, rollback, and lost-ack proof remain IF-E1-16 and NOT RUN. No provider call. This Change is not joined.

T03 receipt and arithmetic tests; SQL 16 checks actual exclusive constraint, concurrent claim and settlement, rollback and duplicate/lost ACK. No provider. Reconciliation consumes only existing claim in 11.
