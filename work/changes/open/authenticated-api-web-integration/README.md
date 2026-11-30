# Authenticated API & Web Integration E1 | construction delivered; corrective candidate

**Standing:** owner-ratified `eaa59a7a5f9b4115a1289283255fab1fb45142a5`, [pass-02](../../../designs/open/authenticated-api-web-integration/committee/pass-02.md) DEFENDED and [owner decision](../../../designs/open/authenticated-api-web-integration/OWNER-ACCEPTANCE.md). Source planning base `2fe07fa06fdfd49fb887622329429d2e6867107b` (`main`); canonical promotion persisted; refined source mapping at `2fe07fa06fdfd49fb887622329429d2e6867107b`. **12 Changes / 37 task cards; independent [pass 02](readiness/pass-02.md): READY at `a434291a1b3e6870c8a17fef4b99f43b1de0c78b`.** All 12 eligible within declared source dependency gates; H01–H03 closed, 0 new confirmed material blockers. This group register owns current disposition; unchanged authored card labels are historical candidate labels. **Initial construction commissioned 2026-12-01 and reported completed: all 12 Changes / 37 cards joined to `implementation/authenticated-api-web-integration` with archived packets; assigned offline gates PASS; native A2/C2, A4/A5 and owner acceptance NOT RUN (separate authorization).** [Construction contract](CONSTRUCTION.md). [Canonical proof](../../../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1).

**Current disposition:** corrective source construction required before native qualification or owner acceptance. R-H01–R-H06 in [corrective contract](CORRECTIVE-CONSTRUCTION.md); new packets below are proposed, not commissioned.

## Construction graph

| ID | Lasting source outcome | Source predecessors | Cards | Status |
| --- | --- | --- | ---: | --- |
| [D08-E1-01](../../archive/2026-11/other/2026-11-30--d08-e1-01-api-wire/CHANGE.md) | Literal route policy, detached credential capture, fixture codec and native fixed writer | none | 3 | IMPLEMENTED — source `8c1689991`, joined `7816ada5b` |
| [D08-E1-02](../../archive/2026-11/other/2026-11-30--d08-e1-02-native-player/CHANGE.md) | Shared native proof extraction and fail-closed runtime binding | none | 3 | IMPLEMENTED — source `f89898e68`, joined `ab2f89db0` |
| [D08-E1-03](../../archive/2026-11/other/2026-11-30--d08-e1-03-request-custody/CHANGE.md) | Exact per-request receiver/permit/settlement chain | 01, 02 | 3 | IMPLEMENTED — source `bc22e15f6`, joined `6c535f98a` |
| [D08-E1-04](../../archive/2026-11/other/2026-11-30--d08-e1-04-api-composition/CHANGE.md) | Explicit module and existing host shutdown ownership | 03 | 3 | IMPLEMENTED — source `d1294b595`, joined `40dd52faf` |
| [D08-E1-05](../../archive/2026-11/other/2026-11-30--d08-e1-05-web-wire/CHANGE.md) | Strict profile, route and bounded response contract | none | 3 | IMPLEMENTED — source `2d99bc11b`, joined `c425726e2` |
| [D08-E1-06](../../archive/2026-11/other/2026-11-30--d08-e1-06-web-consumer/CHANGE.md) | Browser/SSR owner-bound proof page | 05 | 3 | IMPLEMENTED — source `a118c60e9`, joined `de616d8f5` |
| [D08-E1-07](../../archive/2026-11/other/2026-11-30--d08-e1-07-slot-custody-record/CHANGE.md) | Strict launch selection, durable session metadata and frozen file codecs | none | 3 | IMPLEMENTED — source `2c665d2e6`, joined `d30547295` |
| [D08-E1-08](../../archive/2026-11/other/2026-11-30--d08-e1-08-slot-zero-barrier/CHANGE.md) | Owned positive quiescence and disabled-template CAS | 07 | 3 | IMPLEMENTED — source `d5898100c`, joined `61d8720a8` |
| [D08-E1-09](../../archive/2026-11/other/2026-11-30--d08-e1-09-slot-render/CHANGE.md) | Frozen launch rendering and disabled cold baseline | 07 | 3 | IMPLEMENTED — source `e9ad269b8`, joined `6b1039c89` |
| [D08-E1-10](../../archive/2026-11/other/2026-11-30--d08-e1-10-slot-lifecycle/CHANGE.md) | Existing DER launch/park/recovery integrates positive enable and revoke | 08, 09 | 4 | IMPLEMENTED — source `c66f3136c`, joined `17f4a63e6` |
| [D08-E1-11](../../archive/2026-11/other/2026-11-30--d08-e1-11-joint-source-proof/CHANGE.md) | Compiled cross-owner and transport/driver integration proof | 04, 06, 10 | 2 | IMPLEMENTED — source `66bfa5ca7`, joined `c9bad32e2` |
| [D08-E1-12](../../archive/2026-11/other/2026-11-30--d08-e1-12-native-harness/CHANGE.md) | Maintained explicitly authorized native qualification route | 11 | 4 | IMPLEMENTED — source `312869532`, joined `04efc6db8` |

Target `implementation/authenticated-api-web-integration`, create from verified main with accepted design and readiness packets only on later explicit commission. Each Change has its own `change/d08-e1-NN-<slug>` linked worktree, joins only recorded Design target with existing serialized join lock. No queue change or auto-next commission. Cards serial within Change; 01, 02, 05, 07 independent by writes, once readiness/commission permits; 03 after 01+02, 04 after 03; 06 after 05; 08 and 09 after 07, 10 after both; 11 joins 04/06/10; 12 after 11. 08 reads startup/renderer paths written by 09 but consumes frozen baseline interface, not their unlanded implementation; reconcile same target before join. No write overlap between those two. Cross-Design collisions: API app/identity/provider bootstrap, web route/profile and session transport, dev lifecycle/renderer and workload chart are shared across programmes; inspect actual active refs/worktrees and coordinate serialized affected writes. No concurrent generated/build artifacts in same worktree. No separate architecture approval between independent source edges.

## Proof and integration boundaries

01–10 source postconditions and their assigned focused offline tests; pending joint acceptance explicitly permitted on isolated Design branch only. No incomplete enabled composition or live slot. 11 owns joint compiled/installed dependency and legacy regression proof D08-A1–A3; 12 owns maintained native harness source, not native run. D08-A4/A5 actual session/DB/browser/C2/slot activation and recovery require separate owned-slot permission and evidence. Native adoption, main integration and source acceptance remain distinct. If a later explicitly authorized inactive source acceptance occurs, D07/M1 remains gated on actual selected path proof. Existing private operator 0/26 and Next C2 remain outstanding, not waived. No broad test swarm or provider/spend. No global barrier for other designs.

## Original independent readiness and historical planning boundaries

The complete proposed construction batch is specified by [API](API-CONSTRUCTION.md), [Web](WEB-CONSTRUCTION.md), [slot](SLOT-CONSTRUCTION.md), [native proof construction](NATIVE-PLANNING.md) and each actual card/source/proof file. Source baseline `2fe07fa06fdfd49fb887622329429d2e6867107b`; all actual source still NOT RUN. 10 splits exact readiness observation from launch and park custody; 12 splits authority/receipt, test-only seed/fault, browser/HTTP and orchestration. 07/10 share CLI/session owner files only through their real dependency; 09 startup/renderer before 10; 08 consumes prior immutable source and no 09 import. Preserve four independent initial candidates 01, 02, 05, 07. 11 exact installed source proof only; A2 native ingress/C2 and A4/A5 native fault/activation explicitly held for later owner-authorized run. No new architecture decision claimed ratified; selected physical execution/proof details are reviewer targets. [Planner audit](PLANNER-AUDIT.md).

[Original pass 01](readiness/pass-01.md) and [final pass 02](readiness/pass-02.md) are preserved unchanged. H01–H03 closed by independent pass 02 at `a434291a1b3e6870c8a17fef4b99f43b1de0c78b`; Changes 01–11 unaffected, 12 ready after 11. Prior 3 Medium and 1 Low findings remain deferred. Installed dependency internals, full independent migration FK census and all native execution remain unverified; stop on actual contract discrepancy. No commission, branch creation, main source join, native run or provider spend. Recheck exact source/predecessor receipts, local worktrees and in-flight writes at dispatch. D06/D09/D07 future binding remains separate.

## Initial construction receipt and reported deferred findings (2026-12-01; historical)

All 12 Changes joined with archived packets (rows above carry source and join SHAs). Assigned offline gates PASS; joint D08-A1–A3 source proof PASS in 11 (api 258/258, web 304/304, tools+infra 284/284). **NOT RUN:** native A2/C2 ingress, A4/A5 activation/fault/recovery, native entrypoint, browser, live cluster/PostgreSQL, real `observeD08Ready` positive path, owner acceptance. Only Critical/High block; the following are Medium/Low with owners (planner unless stated):

| Sev | Finding | Owner |
| --- | --- | --- |
| Medium | 10: ordinary v2 up/park read the inventory only when a D08 fixture or opt-in dep is present; S4c wants it for every v2 production park/up (unconditional form breaks 7 existing `dev-tilt` tests that run no kubectl). | planner / next DER Change |
| Medium | 10: missing-session rollback inventory verification (S4c) and orphan-session gating on `status`/`exec` not implemented; launch is covered by the T02 fence. | planner |
| Medium | 10: owner check skips the namespace-UID comparison when the owner record has no recorded UID; real `observeD08Ready` positive path only exercised via injection. | planner / native A4 |
| Medium | 08/10: renderer-catalog container-name cross-check absent (`catalog.containers` does not exist); barrier uses the single observed container name (JSON-patch `test`). Ambiguous-after-patch polls to the deadline instead of failing at once (Low). | planner |
| Medium | 12 T03/T04 assumptions to confirm at native run: `proveHttpAndBrowser` optional `io.serviceHttp`; `verifySessions()` result shape. | native run owner |
| Low | Card prose says unmarked/HTML responses are `unavailable`; W2 and code return `protocol`. A2 prose uses `owner_changed`/`unavailable`; `RefusalCode` is `web_owner_changed`/`web_unavailable`. | planner (doc) |
| Low | 03 card does not enumerate its "18+4" model discriminators; coverage follows A4 text (24 tests). | planner (doc) |
| Low | 09 renderer accepts a cwd inside the owner checkout (S3b says "exact attached checkout"). | planner |
| Low | 11: a client half-close (FIN) right after a complete POST loses the response while native proof is pending (observed on the compiled lane). Check at native A2. | native run owner |
| Low | Incidental prettier line re-wraps on a few legacy lines in 05/07/09 commits (2–23 deleted lines per file, behavior-preserving, tests green). Pre-existing lint: `apps/web/proxy.ts` no-control-regex, `web-transport.ts` no-useless-assignment; `tools/` is not lint-clean at baseline. | none |

## Focused corrective construction (2026-12-01)

Actual implementation target baseline [`1990a421c2070db107f3428483692e1a27386fed`](https://github.com/DenisSkulovic/offscreen-rpg/commit/1990a421c2070db107f3428483692e1a27386fed); observed main `28538c6df57fff434044e31a9a66e252a8121a27`. Initial 12 Changes/37 cards joined and archived, reported offline gates PASS; **not accepted**. Planner source assessment confirms material deviations R-H01–R-H06; native A2/C2/A4/A5 blocked by incomplete source and missing separate authorization. [Corrective source contract and finding map](CORRECTIVE-CONSTRUCTION.md). No architecture amendment. Original receipt is historical; classifications of confirmed safety/essential proof defects superseded by corrective map.

| Change | Outcome | Source predecessors | Cards | Disposition |
| --- | --- | --- | ---: | --- |
| [D08-E1-R01](2026-12-01--d08-e1-r01-lifecycle-custody/CHANGE.md) | Restore mandatory owned lifecycle fences and real selected readiness | none | 4 | Proposed; independent readiness pending |
| [D08-E1-R02](2026-12-01--d08-e1-r02-native-proof-custody/CHANGE.md) | Make native scope, wire and browser proof discriminating and fail closed | none | 4 | Proposed; independent readiness pending |
| [D08-E1-R03](2026-12-01--d08-e1-r03-native-physical-composition/CHANGE.md) | Ship the actual authorized native runner and retain honest proof/cleanup disposition | R01, R02 | 4 | Proposed; independent readiness pending |

12 serial cards total across three Changes. R01/R02 independent by writes, R03 consumes both. Use existing target, isolated change branches and locked joins. New commission after focused independent packet review; no live execution, main integration or owner acceptance. Actual source/installed runtime checks NOT RUN by planner; verify local worktrees and cross-Design collisions. No rework of unaffected Changes or deferred editorial findings.
