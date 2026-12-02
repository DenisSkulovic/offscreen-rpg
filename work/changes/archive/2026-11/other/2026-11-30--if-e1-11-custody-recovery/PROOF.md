# IF-E1-11 | assigned proof

Source accepted at the commit that adds recovery.ts. usage-custody tests 137/137 PASS after `pnpm exec turbo run build --filter=@offscreen/story-engine --filter=@offscreen/usage-custody...` and `pnpm --filter @offscreen/usage-custody test`. The package command alone needs the story-engine dist that the authority test imports. Native SQL race and terminal identity remain IF-E1-16 and are NOT RUN. Operator factory remains IF-E1-15.

T03 pure recovery and narrow export proof; actual SQL/native terminal identity and race proof 16; protected local operator path 15. No external lookup or live mutation now.
