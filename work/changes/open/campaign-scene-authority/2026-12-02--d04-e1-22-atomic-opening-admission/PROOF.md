# D04-E1-22 | assigned proof (NOT RUN)

From root `pnpm exec turbo run build --filter=@offscreen/campaign-authority...`; `pnpm --filter @offscreen/campaign-authority exec node --test test/opening-atomicity.test.mjs test/recovery-entry.test.mjs test/transition-outcome.test.mjs`; `pnpm --filter @offscreen/campaign-authority exec tsc -p tsconfig.fixture.json`. Verify callback throw rather than normal post-mutation refusal and final consume/fence ordering against actual source. Verify no public codec, migration, fixture schema, DB owner or lockfile changes. Record exact exits/counts and any affected caller mismatch. No native/PG/child/provider execution.

Required later real proof: A06/A07, C16/C17, full native rollback/COMMIT and actual original retained preparation + exact permit custody. Source/offline tests here cannot establish actual native settlement. No acceptance or main integration permission.
