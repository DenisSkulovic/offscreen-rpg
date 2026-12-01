# IF-E1-18 | Assigned proof

Assigned proof matrix (planned). Actual offline results are in the closure sections below; every SQL/native boundary remains NOT RUN. No live resource or funded authority.

| Boundary | Positive | Discriminating negative | Owner |
| --- | --- | --- | --- |
| Legacy verifier/cutover | exact row digest, linked original facts, payable claim and provider-free explicit witness | crossed ID/link/digest, missing tokens, unknown marker/issuer, duplicate claim | T01 compiled tests at T04 |
| Projection | actual400 once; original time/classification; exact imported claim; generic completion and enriched lookup reconstruct exact final facts digest/vector | malformed/unknown even nonmatching, changed charge/time, crossed plan/wire, changed/missing claim or metering, non-1 request/nonzero jobs, unresolved outside window, >10000 | T02/T03 |
| Protected publication/admission | actual operator verifier called; exact pointer, permit eligibility only within total | unproved, changed fact, cap exhausted; no writes; existing-open replay after reserve and first settle returns stable identity/current revision/time with zero writes; changed immutable hash and corrupt evolving partition refuse | T03/T04 |
| Dispatch | prior actual + current U/P; exact 400+12000+27630, cap40030; same-period t1 used in receipt and CAS | cap40029, wrong window, foreign liability, changed facts, unresolved never expires; fixed/rolling cutoff crossing, expired deadline/binding/grant, backwards/invalid clock; zero writes/no permit | T04 |
| Owned historical fixture | exact seed and prefix immutable; actual witness reused | malformed seed/crossed target/changed original/missing read | T05 |
| Real SQL | distinct independent platform budget v2 cap40029 / v3 cap40030; both plans valid, inherited v1 unchanged; actual runtime deny/admit and two rounds, legacy 400 unchanged, exact claim, new settled24000/reserve0 | zero/double count would fail threshold; other current negative SQL cases preserved | T06 construction; joint owner live NOT RUN |

**Root offline gates:** T04 build `pnpm exec turbo run build --filter=@offscreen/usage-custody... --filter=@offscreen/inference-custody-cli...`; then `node --test packages/commerce/usage-custody/dist/test/{legacy-cutover,legacy-history,new-history,history,operator,admission,dispatch}.test.js`. T06 final affected build (same filters plus `--filter=@offscreen/inference...` if compiled outputs changed); `pnpm --filter @offscreen/usage-custody test`, `pnpm --filter @offscreen/inference-custody-cli test`, `node --test packages/commerce/usage-custody/dist/test/cross/{openrouter-settlement,recovery-lookup}.test.js`, `node --test --test-timeout=60000 tools/verification/suites/packages/inference/qualify.test.mjs`, `node --check` changed MJS and `git diff --check`. Run only at assigned gate, not after every child. Root shell brace expansion assumes Bash. No monorepo battery at each worker. Record exact actual output/exit and SHA. Preserve IF17 assigned closure gate; no implicit deferral. Native/SQL proof and actual retained live provenance remain mandatory separately. All 25 fixtures NOT RUN; P01-blocked prevents global qualification.

## T06 construction receipt (offline only)

Added 25th segment `historical-import/history-projection` (fresh owned fixture after `historical-import`, before composite; registry/manifest counts 24 -> 25; P01-blocked unchanged). `newScenario({historyProjection:true,platformCap:40030,...})` initializes the platform profile `platformDefs(100000)` and an independent platform scope snapshot with `plat-history-money` (3-day rolling, 40030) in place of the scope's `plat-money`. `publishHistoryProjectionCap` publishes rev2/v2 cap 40029 then rev3/v3 cap 40030 (only that limit changes, verified against stored rows). The case: actual `h.open` refused/insufficient-allowance at v2 with unchanged `budgetRows`; resolver (`authority.ts::resolveAllocationPlanFromAuthority`) over the stored positive plan with only the platform snapshot replaced by stored rev2 is allowed (limit 40029, reserve 39630; inherited v1 100000); v3 restored, same grant/deadline, E39630 admitted; two real dispatches with 12000 charges; history window U+P 27630 after the first settle; close; account/run settled 24000 reserve 0; operation closed; legacy attempt/funding/run/operation/generation/claim rows byte-unchanged; journal facts primitive only. `knownHistoryQuotaCount` renamed `retainedClaimCensus` (census, not quota proof). Composite: missing snapshot refuses; explicit empty present snapshot admits with no `acct-money` allocation and is closed.

Offline proof: `qualify.test.mjs` (fake-backed registry, arithmetic, source structure and fake-q case shape with discriminating negatives). Count updates 24 -> 25 (and fixture/rm/create counts 25 -> 26 with the native ledger fixture; ordinal acquire counts +1 where historical-import precedes composite). These are not SQL proof.

NOT RUN: all 25 SQL segments, including history-projection; all native groups; closure battery (parent-owned).

## Final closure battery (offline source proof only, 2026-12-01)
Worktree `offscreen-rpg-if-e1-18`, source HEAD `b1dd39353` (T01 `4a6d211cb`, T02 `c7d5419cf`, T03 `db491e3a9`, T04 `4531c36b0`, T05 `731b2ed57`, T06 b1dd39353). Parent-run; workers' claims re-run independently. Observed model: Sonnet 5.5.

| Command | Exit | Result |
|---|---|---|
| turbo build (usage-custody, inference-custody-cli, inference, agent-core, agent-worker, db-migrations, with dependencies) | 0 | 25/25 |
| `pnpm --filter @offscreen/usage-policy test` | 0 | 35/35 |
| `pnpm --filter @offscreen/usage-custody test` | 0 | 197/197 (was 155) |
| `pnpm --filter @offscreen/inference test` | 0 | 99/99 |
| `pnpm --filter @offscreen/agent-core test` | 0 | 43/43 |
| `pnpm --filter @offscreen/inference-custody-cli test` | 0 | 10/10 |
| `pnpm --filter @offscreen/agent-worker test` | 1 then 0 | first run 171/172: stale cached bundle-receipt (same diagnosed artifact as IF-E1-17); after `turbo run build --filter=@offscreen/agent-worker --force` 172/172 |
| cross openrouter-settlement + recovery-lookup | 0 | 3/3 |
| `qualify.test.mjs` | 0 | 112/112 |
| db-migrations check:history / check:schema | 0 / 0 | PASS |
| `node --check` fixture-db, sql-cases, native-cases, qualify, qualify.test; `git diff --check` | 0 | |

Task dispositions: T01–T06 done (offline). No production visibility widened; no migration; no live resource.
NOT RUN: all 25 SQL segments (including history-projection) and 5 native groups against real Docker/PostgreSQL/Temporal; funded runs. P01 remains pending (IF-E1-19).
Held/unverified live assumptions: plan entries expose definitionRevision == version and scope 'platform'; scope-snapshot JSON round-trips through the resolver; closed operation state 'closed'; admin role can read drizzle.__drizzle_migrations; generation.attemptId non-null on real legacy rows (stricter positive-fact rule); lookup receipt requires outcome failed-known-usage. Untested branches: second-active-operation conflict in dispatch; operator publication crossing is source-asserted. verifyRetirementQuiescence still reads legacy rows without the frozen verifier (IF-E1-19).
