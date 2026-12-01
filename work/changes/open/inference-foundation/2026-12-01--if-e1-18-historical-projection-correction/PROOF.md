# IF-E1-18 | Assigned proof

Planning only. Everything below NOT RUN. No live resource or funded authority commissioned.

| Boundary | Positive | Discriminating negative | Owner |
| --- | --- | --- | --- |
| Legacy verifier/cutover | exact row digest, linked original facts, payable claim and provider-free explicit witness | crossed ID/link/digest, missing tokens, unknown marker/issuer, duplicate claim | T01 compiled tests at T04 |
| Projection | actual400 once, original dispatch time, selector own classification, exact imported claim | malformed/unknown even nonmatching, zero/duplicate/different claim, missing scope identity, unresolved outside window, >10000 | T02/T03 |
| Protected publication/admission | actual operator verifier called; exact pointer, permit eligibility only within total | unproved, changed fact, cap exhausted; no writes; exact existing-open replay does not reserve again, changed tuple refuses | T03/T04 |
| Dispatch | prior actual + current U/P; exact 400+12000+27630, cap40030; no second charge | cap40029, wrong window, foreign liability, unresolved never expires; no permit | T04 |
| Owned historical fixture | exact seed and prefix immutable; actual witness reused | malformed seed/crossed target/changed original/missing read | T05 |
| Real SQL | threshold 40029 deny / 40030 admit and two rounds, legacy 400 unchanged, exact claim, new settled24000/reserve0 | zero/double count would fail threshold; other current negative SQL cases preserved | T06 construction; joint owner live NOT RUN |

**Root offline gates:** T04 build `pnpm exec turbo run build --filter=@offscreen/usage-custody... --filter=@offscreen/inference-custody-cli...`; then `node --test packages/commerce/usage-custody/dist/test/{legacy-cutover,legacy-history,history,operator,admission,dispatch}.test.js`. T06 final affected build (same filters plus `--filter=@offscreen/inference...` if compiled outputs changed); `pnpm --filter @offscreen/usage-custody test`, `pnpm --filter @offscreen/inference-custody-cli test`, `node --test packages/commerce/usage-custody/dist/test/cross/{openrouter-settlement,recovery-lookup}.test.js`, `node --test --test-timeout=60000 tools/verification/suites/packages/inference/qualify.test.mjs`, `node --check` changed MJS and `git diff --check`. Run only at assigned gate, not after every child. Root shell brace expansion assumes Bash. No monorepo battery at each worker. Record exact actual output/exit and SHA. Preserve IF17 assigned closure gate; no implicit deferral. Native/SQL proof and actual retained live provenance remain mandatory separately. All 25 fixtures NOT RUN; P01-blocked prevents global qualification.
