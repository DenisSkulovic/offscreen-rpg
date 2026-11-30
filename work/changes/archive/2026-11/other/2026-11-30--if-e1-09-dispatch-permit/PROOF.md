# IF-E1-09 | assigned proof

T03 private permit and transition tests ran before join. Actual grant races, close-versus-dispatch, window rollover, and commit ambiguity remain IF-E1-16. No POST was made from custody.

Evidence at source `2eebe65f6`: `pnpm --filter @offscreen/usage-custody test` 51/51 PASS after building story-engine. The new cases cover one permit, a second consume, rollback, and an unknown commit that does not authorize a send.
