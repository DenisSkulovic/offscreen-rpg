# W6-11 | Joint provider-free qualification of the first-story journey

**State: COMMISSIONED.** [Group](../EPIC.md) releases fixture/test authorship against settled interfaces; real stack execution consumes the actual required source, and T07 aggregate qualification waits for all required joins. No deployment or integration into main is authorized. Implementation branch `implementation/wave-vi-first-playable`; Change branch `change/w6-11-joint-qualification`.

- **Kind:** qualification with a small amount of test harness source. No product behavior is added.
- **Authority:** owner ratification of the Wave VI designs and shared contracts at `7aa286d42` (2026-12-06), scope: design, canon promotion and construction planning; group commission (2026-12-06) for construction, with task-level source releases and final proof boundaries in [TASKS](SUBTASKS.md).
- **Harness decision:** Playwright, per [stack web, testing](../../../../../../../.agents/rules/stack-web.md#testing) rule (D). This was the settled resolution of group gap 23 and needs no owner decision.

**Outcome.** One provider-free run of the assembled stack proves the cross-Change obligations that no single W6 Change can prove alone:

- the first-story journey in a real browser through the real API, domain, Temporal Worker and publication ([FSX §10](../../first-story-experience/E2-CANDIDATE.md#10-proof-cases-all-not-run) last row);
- the browser, live-progress and failure rows of FSX, [LWP §13](../../live-writer-progress/E2-CANDIDATE.md#13-proof-all-not-run-provider-free), [DWB §10](../../story-workbench/E2-CANDIDATE.md#10-proof-all-not-run-provider-free) and [PLIB §9](../../product-library/E2-CANDIDATE.md#9-proof-cases-all-not-run) P-06 and P-07, which the predecessors routed here;
- process-level faults across separate API and Worker processes, on top of the in-transaction fault proofs that W6-04, W6-06 and W6-07 already own;
- the measurement gates: T0 lock-hold p99 under queueing ([DUR §5](../../durable-agent-execution/E2-CANDIDATE.md#5-usage-composition) capacity paragraph, canon M02), evidence volume ([CONVERGENCE §10](../../CONVERGENCE.md#10-proof-obligations-all-not-run) item 7) and the 1,000-edition archive plan (P-07);
- one aggregate re-run of every predecessor native suite against the single joined target, with the full migration stream applied from empty.

Scripted fixtures prove plumbing, authority, money and recovery. They never prove creative quality or live supplier behavior.

**Measurable postconditions:**

- `pnpm --filter @offscreen/web test:e2e` runs the browser suite against a stack it starts itself on loopback: disposable PostgreSQL 18, disposable Redis, the pinned Temporal dev server, the API, the `story-play` Worker role and `next start`.
- The production auth configuration is unchanged. Test sessions are minted by a fixture-only Better Auth instance (the maintained `better-auth/plugins/test-utils` plugin) sharing the test database and secret. No route, flag or provider is added to `apps/api` or `packages/platform/authn` for testing.
- Any non-loopback request from the browser or any stack process fails the run. Unset environment means NOT RUN, never PASS.
- A receipt under this packet records the exact target SHA, tool versions, every case result and the measured numbers.

## Predecessors (exact postconditions consumed)

| Predecessor                                       | Consumed                                                                                                                                                                          |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WVW-07, WVW-08 (incl. T04b, T05a), WVW-09 on main | Story Play working custody, publication, admission branches, archive reads; WVW-09's writer-joint suite for the aggregate re-run. STOR-Q2 stays WVW-09's and is not repeated here |
| W6-01, W6-02, W6-03                               | Stories settings and provenance; Storyteller built-ins; the starter release and prepared launch                                                                                   |
| W6-04 (incl. T07)                                 | `financeTransaction`, Run binding, permit claim, clearance; the disposable composition fixture role and the T07 harness                                                           |
| W6-05 (joined `84f88fd2e`)                        | `MODELS_TRANSPORT=scripted` transport and `assertStrictRouting`                                                                                                                   |
| W6-06                                             | T0, decisions, opening start, retry, status reads; native suite                                                                                                                   |
| W6-07, W6-07b (joined `664a8b6f9`)                | Workflows, the generic Worker host with `WORKER_ROLE=story-play`, the fault hooks of W6-07 T07, recorded histories for replay; the payload codec and claim check                  |
| W6-08                                             | `/api` routes, `OwnerTagGuard`, Problem Details, SSE and polling                                                                                                                  |
| W6-09                                             | Web routes under `app/(authenticated)`, `OwnerScope`, the live progress client                                                                                                    |
| W6-10, W6-10b                                     | Workbench inspection in `development-poc`; catalogue, archive and viewer                                                                                                          |

## Scope boundary

- **In:** browser end-to-end tests, the stack launcher for them, the process-fault driver, the measurement driver, the aggregate run and its receipt.
- **Out:** paid calls and live keys; deployment, a shared namespace, bucket, database or Redis; proxy buffering against the real host (LWP §13, needs authorization); Redis ACL isolation (LWP §14, held); production grants for composed transactions (Usage owner plus security review); creative quality; Usage lane concurrency, OD-W6-10, fork and Collections withdrawal.
- **Not re-proven here:** in-transaction fault windows already owned by a predecessor's G02 (for example the four owner-named durable cases in [W6-07 PROOF](../w6-07-durable-execution/VERIFICATION.md#g02-cases)). W6-11 re-runs those suites in T07 against the joined target and adds the process-level and HTTP forms only. It adds no production fault hook.
- **No product change:** a failing case is reported to the owning Change. W6-11 does not fix product source; the custodian routes the correction.

## UI dependency

The browser suite drives the W6-09, W6-10 and W6-10b screens through user-facing locators (role, label, text), never through component internals or design-system class names. A later UI-D01 E2 migration therefore changes no W6-11 case unless the user-visible behavior changes.

## Design-level acceptance left open

- Real creative quality and live supplier behavior: separate paid-call authorization.
- The decision on a T0 lock-hold threshold, and any finance-lock sharding, belongs to Usage and the owner; W6-11 records the measurement only.
- Any retention or volume limit (DWB §6, CONVERGENCE §4.4) is decided from the measured numbers by its owner, not here.
- Owner product acceptance of the first-story experience.
