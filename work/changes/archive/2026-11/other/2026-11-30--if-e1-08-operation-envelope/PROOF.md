# IF-E1-08 | assigned proof

T04 source tests ran before join. Actual concurrent opens, rollback of every window, grant replacement, and a lost commit remain IF-E1-16. No SQL was executed.

Evidence at source `3d25bba43`: `pnpm --filter @offscreen/usage-custody test` 43/43 PASS after building story-engine. The new cases cover the 10000 envelope, one child request, an unclipped overrun, and a handle that can be consumed once.
