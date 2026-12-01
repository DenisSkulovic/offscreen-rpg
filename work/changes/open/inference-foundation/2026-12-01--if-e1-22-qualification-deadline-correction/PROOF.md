# IF-E1-22 | Assigned proof

Planned, NOT RUN. Exact SHA and commands in eventual receipt.

| Boundary | Required discriminator | Owner |
| --- | --- | --- |
| Phase completion | timer armed before invocation; fake synchronous work advances clock past/equal deadline without timer; late resolve/reject never PASS; normal completion before deadline succeeds | T01 |
| Grace / custody | cooperative abort settles then safe release, ignored abort retains owner receipt and no next case/cleanup, acknowledged late acquisition within grace only owner release; obsolete callback cannot mutate final journal | T01 |
| Suite ceiling | phase and group cumulative execution bounds, cleanup reserve, finalization and correspondence consume time; all group rows green but overall late => FAIL, forged elapsed refused; backward clock refuses | T01/T04 |
| Sync adapter | min(remaining, requested,60000), no command if zero, bounded local child, actual result/ack not lost; timeout/skipped inspect cannot prove absence, raw secret not emitted | T02 |
| SQL fixture | real createFixtureDb with owner seams: deadline prevents next grant/migration/effect, acknowledged create with missing owner pre-start ID retained, unacknowledged no cleanup, fresh owner cleanup after expiry, unsettled/failed disposal no destructive deletion, journal-only failure still safe owner cleanup | T02 |
| Native | functional liveDeps/createNativeFixture seams use same clock/control, namespace run bounded rich result, next start/signal/cancel/fake fetch refuses at expiry; ack before gate; timeout with unsettled work retains ownership, fresh close safe | T03 |
| Manifest and prior regressions | 25 SQL segments, 5 native groups; scoped PARTIAL exit3, all PASS only in bounds/complete journal; IF20 unproved crossing, IF21 grant and authority fixture shape unchanged | T04 |

Final: `node --test --test-timeout=60000 tools/verification/suites/packages/inference/qualify.test.mjs`; `node --check` each changed .mjs (including deadline-control), `git diff --check`. Verify only scoped fixture/runner/docs paths changed; no production delta relative IF21. Prior full typed suite receipts reused, no meaningless rerun absent affected source. Test counts may grow; report actual. No live or funded operations. On successful Change closure archive and join into implementation/inference-foundation, then independent focused final source acceptance Pass 02 for H01–H05. Actual SQL/native 0/25 and 0/5 remain NOT RUN until separately authorized; final Design acceptance held.
