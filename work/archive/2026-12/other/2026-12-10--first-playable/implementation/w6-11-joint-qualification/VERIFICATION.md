# W6-11 | Proof

Current standing: nonfinal Workbench T01/T04 source and metadata browser proof joined with DWB-E3-01 (`463fadfbf`); [shared E3 join receipt](../../../../story-workbench/2026-12-09--dwb-e3-01-embedded-workbench/VERIFICATION.md#join-qualification-2026-12-09) records ordinary profile 15 passed / 2 blocked, opt-in profile 13 passed / 3 held, including running, failed, 320px, scrolling and clean global teardown. The exact test-only Next version lookup substitute preserves the egress guard; reuse this proof once. The earlier journey run is recorded in the Wave VI group register. Remaining held details/preview, other scenarios, measurements and G04 aggregate stay open; no blanket PASS. Provider-free throughout: the W6-05 scripted transport on `synthetic_only` lanes. Nothing proven here carries over to live supplier behavior or creative quality.

## Environment

- One disposable PostgreSQL 18 (`DB_TEST_ADMIN_URL`), one disposable Redis (`CACHE_TEST_REDIS_URL`), the pinned Temporal dev server (`TEMPORAL_CLI`, digest checked), all on loopback. No shared namespace, bucket, database or Redis.
- Isolation: `unshare --net` when every dependency is reachable inside the namespace; otherwise the browser route guard plus the Node egress guard (T01 step 4). The receipt names the mode.
- The runtime database role is the disposable composition fixture role (W6-04 T07). Production grants stay a held funded-activation gate.
- Unset variables mean NOT RUN, never PASS.

| Gate                         | Before                           | Content                                                                                                                      |
| ---------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| G01 source                   | Join                             | `apps/web` typecheck and lint including `e2e/**`; the check that no production module imports `test-utils`; `test:e2e` smoke |
| G02 joint browser and faults | Join                             | T02–T05 cases below                                                                                                          |
| G03 measurements             | Join (recorded, not thresholded) | T06 numbers                                                                                                                  |
| G04 aggregate                | Group acceptance                 | T07 receipt                                                                                                                  |

## G02 cases

| Source           | Cases                                                                                                                                                                                                                                                                                                                                                                                                                      | Task          |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| FSX §10          | Vertical browser run (last row); prompt round-trip; anonymous draft and sign-in return; quote changes; lost PUT and `launch_unknown`; re-login remount; account switch; two tabs at one boundary; SSE gap and fallback; opening known failure and retry; funding hold; 320 px, zoom and keyboard; archive gating                                                                                                           | T02, T03, T04 |
| FSX §6           | Owner tag 428, 400 `web_owner_malformed`, 409 and remount with no old-tag request                                                                                                                                                                                                                                                                                                                                          | T02           |
| SCP §11          | Prepared launch repeated, concurrent and independent: one story each, no provider call, no money record                                                                                                                                                                                                                                                                                                                    | T02           |
| LWP §13          | Dropped subscriber, Redis loss and restart, API restart, slow client, reconnect gap, polling fallback, two users and two tabs                                                                                                                                                                                                                                                                                              | T03, T05      |
| DWB §10 / E3 N03 | T01/T04 ordinary release and separate opt-in Workbench profiles; real synthetic identity/designation and native HTTPS rewrite, embedded/standalone metadata, authorization with and without designation, no admission from tab switches; typed heartbeat and denial/reconnect. Held exact bodies/expense/revisions/preview remain separately NOT RUN until their own gates. Reuse one receipt for N03, no duplicate stack. | T04           |
| PLIB §9          | P-02 joint race, P-06 scope switches, P-08 in a real browser                                                                                                                                                                                                                                                                                                                                                               | T04           |
| DUR §12          | Process forms of cases 9, 10, 13, 15 and 16                                                                                                                                                                                                                                                                                                                                                                                | T05           |
| CONVERGENCE §10  | Items 1, 3 and 8 through HTTP                                                                                                                                                                                                                                                                                                                                                                                              | T02           |

**The four owner-named durable cases** (input erasure between T1 and T2, fresh dispatch authority, reserved-step recovery, ambiguous commit outcomes) are proven in [W6-07 G02](../w6-07-durable-execution/VERIFICATION.md#g02-cases) with in-process fault hooks. W6-11 re-runs that suite on the joined target (G04) and adds their HTTP and process-level forms in T05 cases 1, 3, 4, 6 and 7. It adds no production hook to reach a window inside a transaction.

## G03 measurements

| Measure                                                                                             | Owner of the threshold              | Task |
| --------------------------------------------------------------------------------------------------- | ----------------------------------- | ---- |
| T0 lock-hold p50/p95/p99 and `lock_timeout` refusals at concurrency 1, 8, 32; T1, T2 and B per step | Usage and owner (DUR §5, canon M02) | T06  |
| Evidence rows and bytes per step, attempt and story; Temporal history per Run                       | DWB §6 and CONVERGENCE §4.4 owners  | T06  |
| Archive plans and latencies at 1,000 editions (P-07)                                                | LIB                                 | T06  |

## G04 aggregate

Every predecessor's G02 suite, WVW-09 writer-joint, `test:agent-durable`, the W6-07b native suite and DUR case 12 replay, on one target SHA with the migration stream applied from empty; then T02–T06. STOR-Q2 is WVW-09's and is read from its receipt, not repeated.

## Owned elsewhere

- Paid-call proofs (C01, H01, H02, DUR case 17 live form), proxy buffering against the real host, Redis ACL isolation: held, need separate authority.
- Creative quality: separate paid-call authorization.
- Owner product acceptance of the first-story experience.
