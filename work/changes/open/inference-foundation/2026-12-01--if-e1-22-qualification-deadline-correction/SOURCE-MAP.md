# IF-E1-22 | Source anchors

Baseline `71dd72206117f5e2bc02784994660e946798f7ad` + IF21 source join. H = `tools/verification/suites/packages/inference`.

| Boundary | Actual anchors | Decision |
| --- | --- | --- |
| Phase timing | H/qualify.mjs:270–341 runner admission,383–420 bounded,422–566 loops/final | monotonic absolute clocks, timer first, completion recheck, distinct expired/settled/unsettled, no late success, no next case on failure |
| Final receipt | H/qualify.mjs:133–265 verifyJournalCorrespondence; 553–585 final; 710–742 summarize/main | include measured elapsed, journal/result correspondence, recheck after close/verifier before PASS/PARTIAL |
| Sync adapter | H/qualify.mjs:590–633 createCommandAdapter/liveDeps; `infra/platform/common/commands.mjs:26–51 runPlatformCommand`, `infra/platform/temporal/namespaces.mjs:173–283` injection `run`, exact status/absence parser | local guarded spawnSync seam with timeout clamped to remaining phase and <=60s, no shared owner edits |
| SQL fixture | H/fixture-db.mjs:213–243 disposal registry; 328–465 createFixtureDb, checkpoints, setup/release; 842–1568 createSqlHarness | one control propagated through owned command, setup, admin/real port entry, release; no subsequent effect after expired, positive ack preserved |
| Docker owner | `tools/verification/resources/postgres/docker-plan.mjs:283–` synchronous planning; `docker.mjs:50–71 runBounded`,150–225 assertPreStartContainerState,393–406 verifyContainerAbsent,596–686 release/cleanup,803–1107 create | preserve owner plan and API; local guard recognizes exact create acknowledgment, retains partial ID even if owner pre-start error omits it; timeout/refusal is never absence evidence |
| Native | H/qualify.mjs:645–705 liveDeps.acquireNative; H/native-cases.mjs:38–139 createNativeFixture,174–222 fake provider,247–280 poll/plugin,280–498 start/open/worker/cases | pass phase clock/deadline and bounded run seam into namespace owner; checkpoint before each new native effect; preserve exact ack/cleanup and existing DB/Temporal clocks |
| Tests | H/qualify.test.mjs:258–340 makeTimers/fakeDeps,468–554 cancellation,680–692 adapter,805–982 functional liveDeps composition, createFixtureDb resource seam tests | actual runner and composition tests with injected time and commands, no infrastructure |

Own H files and new private H/deadline-control.mjs. No change to platform namespaces/commands or shared postgres owner, production custody or package exports. `OPERATOR-QUALIFICATION-CONSTRUCTION.md` §4 amendment only for clarified same-clock deadline/receipt meaning; existing limits unchanged.
