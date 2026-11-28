# **Database Foundation E1: Independent implementation-readiness review**

## **3 of 4 Changes READY**

Targeted correction required

Critical

# **0**

High

# **1**

Ready Changes

# **3**

Blocked Changes

# **1**

**DBF-E1-01 · Transaction settlement**

Private settlement policy, rollback ownership and retry integrity

READY

**DBF-E1-02 · API lifecycle**

Residual LISTEN connection cleanup failure propagation

BLOCKED

**DBF-E1-03 · Game Authority lifecycle**

Physical work drainage and bootstrap custody

READY

**DBF-E1-04 · Worker relay lifecycle**

Relay and Worker settlement, connection disposal, failure precedence

READY

**Overall judgment:** The batch is well partitioned, proportionate to the existing architecture and sufficiently concrete for bounded implementation. Three Changes can proceed independently following commission. Only the API lifecycle packet requires a focused correction.

G1 migration recovery, G2 release permissions and capacity, and VER04 native qualification remain separately gated. None blocks the three ready construction lanes.

## **1. Review identity and authority**

| Attribute              | Verified value                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| Repository             | [DenisSkulovic/offscreen-rpg](https://github.com/DenisSkulovic/offscreen-rpg?utm_source=chatgpt.com) |
| Reviewed branch        | `main`                                                                                               |
| Reviewed HEAD          | `bd5f119bc97e341ca10c851e52da173f6bdd8993`                                                           |
| Packet source baseline | `b48af7e64ed8d9c818386db034c4b6cafabd244e`                                                           |
| Design reference       | `92ade38d5fe395a6cecbe98d8b18340e8e1fcd57`                                                           |
| Implementation target  | `implementation/database-foundation`                                                                 |
| Date                   | 2026-11-28                                                                                           |
| Authority              | Independent, read-only readiness review                                                              |

[Reviewed commit](https://github.com/DenisSkulovic/offscreen-rpg/commit/bd5f119bc97e341ca10c851e52da173f6bdd8993?utm_source=chatgpt.com) · [Change batch](https://github.com/DenisSkulovic/offscreen-rpg/tree/bd5f119bc97e341ca10c851e52da173f6bdd8993/work/changes/open/database-foundation?utm_source=chatgpt.com) · [Frozen design dossier](https://github.com/DenisSkulovic/offscreen-rpg/tree/92ade38d5fe395a6cecbe98d8b18340e8e1fcd57/work/designs/open/database-foundation?utm_source=chatgpt.com)

Verified the current repository instructions, including `AGENTS.md`, `CHATGPT.md`, the planner investigation and packet-readiness standards, applicable workflow and packet construction guidance, and the review worksheet.

The comparison from the packet's inspected baseline to current main reports documentation, Change preparation and Worker Runtime design additions, with no affected application or database runtime source changes.

The intentional placement of the design dossier on the wiki implementation branch is accepted. No relocation, cherry-pick or renewed architecture defense is required.

**Final HEAD reconciliation:** During the review, main advanced to `3007917370da6080960cd77476a1e4d4ec6b017f`. I inspected the intervening [commit comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/bd5f119bc97e341ca10c851e52da173f6bdd8993...3007917370da6080960cd77476a1e4d4ec6b017f?utm_source=chatgpt.com). Only three Worker Runtime design documents changed. All reviewed packets, applicable instructions, canonical database contracts and affected source remain unchanged.

The final verdict therefore also applies to `3007917370da6080960cd77476a1e4d4ec6b017f`.

## **2. DBF-E1-01: Transaction settlement**

READY

The selected correction is narrow, technically justified and preserves the existing transaction architecture.

### **Selected transaction outcome arbitration**

Acknowledged COMMIT remains successful even after the deadline. Definitive COMMIT refusals retain the existing rollback and conflict-retry path.

### **Source findings**

| Inspected boundary                   | Assessment                                                                                           |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `admission.ts` immediate acquisition | PASS: completion mode reaches the existing settlement guard.                                         |
| `QueuedWaiter`, `tryDrainQueue`      | PASS: mode and original deadlines are preserved across queue admission.                              |
| `managed-client.ts`                  | PASS: both lease paths share the same controller, outstanding count and physical drainage.           |
| `database.ts`, `execute.ts`          | PASS: transaction-specific lease remains private; probes and raw callbacks retain existing behavior. |
| `attempt.ts:runOneAttempt`           | PASS: rollback ownership correctly depends on the attempt's own COMMIT phase.                        |
| `errors.ts:decideTransactionRetry`   | PASS: commit-unknown remains nonretryable even after a confirmed pre-COMMIT rollback.                |
| Public exports                       | PASS: no new public policy or transaction escape hatch.                                              |
| Telemetry                            | PASS: selected correction prevents acknowledged success being recorded as transaction timeout.       |

The important distinction is that `runOneAttempt` only fulfills successfully after an acknowledged COMMIT. Consequently, suppressing the generic post-callback timeout for this particular private execution path does not suppress pre-COMMIT budget enforcement.

### **Proof assessment**

The offline fixtures are feasible against the existing fake clocks, fake clients and transaction test infrastructure. The proposed native fixture is also sufficiently determined: a real PostgreSQL transaction, test-local driver wrapper, independent administrative observation and exact durable-row assertions.

The simulated lost acknowledgement must remain explicitly distinguished from actual wire-level acknowledgement loss. The packet already does this correctly.

The private executor receiving sites were inspected in `database.ts`, `managed-transaction.test.ts`, `database-telemetry.test.ts` and `database.integration.ts`. Exhaustive repository-wide discovery remains assigned to the packet's bounded `git grep` preflight; indexed search did not independently establish completeness.

**Disposition:** T01 can dispatch following commission and the existing source preflight. No architectural correction required.

## **3. DBF-E1-02: API lifecycle**

PLANNER-BLOCKED

Most of the selected lifecycle correction is sound.

### **API resource custody**

Startup order

Database

Cache adapter

LISTEN hub / Nest app

HTTP listen

Failure / shutdown cleanup

Stop SSE / LISTEN

Dispose app

Close cache / DB

Preserve primary error

On ordinary Nest shutdown, hub termination occurs before HTTP disposal. Startup failure additionally uses composition-root fallback cleanup.

The following decisions pass review: acquired-resource tracking in `main.ts`, memoized cache closure, guarded Nest construction, `abortOnError: false`, the earlier shutdown hook, heartbeat termination, pending authorization drainage, and preservation of the primary startup error.

One material failure path remains unresolved.

### **DBF-E1-IR-H01: Pending LISTEN cleanup can falsely settle successfully**

Severity: HIGH · Scope: DBF-E1-02 T02 and affected proof

**Evidence**

- `apps/api/src/modules/stories/story-update-hub.ts:createStoryUpdateHub`
- `ensureListening`
- `close`
- DBF-E1-02 `EXECUTION.md`, section *LISTEN close race*
- DBF-E1-02 `PROOF.md`

The existing `ensureListening` removes the prior client from the published `client` reference before awaiting its disposal. Failed candidate acquisition also has a separate cleanup path.

The packet correctly makes `close()` await `connecting`. However, it does not establish a complete failure-propagation contract for disposal performed by that pending acquisition owner.

### **Residual failure sequence**

1. Reconnect starts and takes custody of the previous PostgreSQL client.
2. The shared client reference becomes null while disposal is pending.
3. Hub shutdown begins and awaits the connecting promise.
4. Prior client disposal rejects, or candidate acquisition fails and candidate disposal also rejects.
5. The acquisition owner absorbs or reports the disposal failure.

   The failed client is no longer available through the shared reference.
6. Hub close can fulfill despite unresolved connection custody.

Logging uncertainty is useful, but it does not make successful closure an accurate settlement outcome.

Additionally, the newly selected closed-during-connect path must retain a safe PostgreSQL error listener until disposal settles. The current implementation installs listeners after LISTEN and removes them during disposal. The packet must distinguish disabling notification/reconnect behavior from prematurely removing error-event protection.

**Required correction**

Amend the existing `EXECUTION.md`, T02 and proof section to specify:

1. The pending acquisition owner records disposal failure separately from acquisition failure, including failed disposal of a prior reconnect client.
2. `close()` observes that cleanup result even when the shared client reference is null. It must not report successful closure when an owned disposal has failed.
3. Preserve the original acquisition/startup rejection; report disposal failure as secondary where appropriate. Do not introduce blind retries, forced disposal or a false physical-absence claim.
4. Maintain nonthrowing error-event protection across acquisition and disposal, while preventing notification processing, recovery signalling and new reconnect scheduling after shutdown.
5. Add discriminating fixtures for close during prior-client disposal rejection and close during candidate acquisition failure followed by candidate-end rejection. Assert shared close rejection, no reconnect, no premature success, and primary-error preservation.

This is a local contract correction, not a request for a new lifecycle framework or a redesign of PostgreSQL connection management.

**Disposition:** Block DBF-E1-02 only. Do not hold 01, 03 or 04.

## **4. DBF-E1-03: Game Authority lifecycle**

READY

The selected design correctly distinguishes HTTP response completion from physical operation completion.

### **Timeout versus actual work settlement**

The response has already failed from the client's perspective, but the database must remain available until admitted work physically settles.

### **Exact timeout coverage**

I inspected the actual timeout call sites in `server.ts` and `branch-evidence.ts`.

# **19 / 19**

Existing timeout sites covered by the selected wrapper mapping

Main story and launch routes

6

Publication

1

Writer scene-round control

3

Writer private-round custody

3

Storyteller task custody

4

Branch evidence

2

The two branch-evidence operations already accept an injected timeout dependency. No additional public interface or modification to that module is necessary.

### **Lifecycle assessment**

| Boundary                                           | Result |
| -------------------------------------------------- | ------ |
| Stop new handler admission                         | PASS   |
| Stop listening before closing connections          | PASS   |
| Observe handler rejection                          | PASS   |
| Await handlers before remaining physical work      | PASS   |
| Dispose database after server drainage             | PASS   |
| Preserve startup and shutdown failure precedence   | PASS   |
| Retain signal handlers during drainage             | PASS   |
| Preserve existing authorization and route behavior | PASS   |

The proposed loopback tests exercise the actual failure condition rather than merely checking a shutdown flag. Existing fake seams and ephemeral HTTP server infrastructure support them.

All named existing test files in the focused gate were located.

The packet correctly excludes hard cancellation and bounded process termination. Indefinitely unsettled work must not be reclassified as safely drained simply to obtain a successful shutdown.

**Disposition:** T01 can dispatch following commission. No dependency on DBF-E1-01's private transaction change.

## **5. DBF-E1-04: Worker relay lifecycle**

READY

The correction preserves the legacy relay's actual SQL and Temporal ownership boundaries.

### **Required shutdown order**

1. Abort further relay polling.
2. Await the in-flight relay operation.
3. Request Temporal Worker shutdown.
4. Await actual `Worker.run()` settlement.
5. Close native and client Temporal connections.
6. Close the application database.
7. Remove signal handlers.

A rejected cleanup phase does not silently bypass subsequent safe cleanup phases.

I inspected `startRuntime`, `runRelay`, `relayOne`, `closeWorkerConnections`, the bootstrap entrypoint and the separate control/execution runtime boundaries.

The actual source confirms the two failure modes targeted by this packet: a rejected relay currently prevents Worker shutdown, and connection disposal can replace a primary Worker failure through `finally`.

The selected helper fixes both without changing the outbox delivery model.

| Concern                                      | Assessment |
| -------------------------------------------- | ---------- |
| Unexpected relay rejection reaches `done`    | PASS       |
| Relay settlement before Worker shutdown      | PASS       |
| Worker settlement before connection disposal | PASS       |
| Both Temporal connections attempted          | PASS       |
| Primary bootstrap/runtime error retained     | PASS       |
| Multiple cleanup failures represented        | PASS       |
| Repeated shutdown shares one promise         | PASS       |
| Control/executor remain SQL-free             | PASS       |

The fake-based tests are feasible with the existing Worker structural mocks and compiled test setup. No native Temporal instance is required to construct and exercise the selected local orchestration.

The pinned Temporal SDK remains unchanged at version `1.24.0`.

**Disposition:** T01 can dispatch following commission. The separate Worker Runtime design is not a blocker. Reconcile ownership before dispatch only if another Change actually replaces the legacy relay implementation.

## **6. Nonblocking findings**

These findings are recorded for durable reconciliation, not for another correction cycle.

| ID            | Severity | Scope and disposition                                                                                                                                                                                                                                                                                     |
| ------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DBF-E1-IR-M01 | Medium   | The DB queued late-COMMIT regression is more discriminating if the fake clock advances a nonzero amount while queued, and COMMIT settles between the original and hypothetical restarted deadlines. Existing admission tests already protect deadline continuity. Retain as DB test maintenance guidance. |
| DBF-E1-IR-M02 | Medium   | Game Authority's physical-drain tests concentrate on a representative snapshot request. A later mutation-path or branch-evidence drain fixture would improve regression resistance. Existing exhaustive source mapping and route suites are sufficient for current construction.                          |
| DBF-E1-IR-M03 | Medium   | API cache closure delegates to the existing Redis adapter, which intentionally absorbs some disposal failures and does not await every pending connection attempt. Do not interpret this batch as physical Redis quiescence certification. Preserve this limitation in the cache technical owner.         |
| DBF-E1-IR-L01 | Low      | The canonical database realization record still says a separate planner decision is required for late-COMMIT arbitration. The normative contract now contains that decision. Reconcile the historical realization wording at closure.                                                                     |

Durable destinations are the existing DB package README/tests for M01, Game Authority code-adjacent documentation for M02, cache documentation for M03, and `docs/technical/platform/database-infrastructure.md` for L01.

No additional Design or Change should be manufactured for these findings.

## **7. Consolidated readiness dimensions**

Following `.agents/references/packet-readiness-review.md`:

| **Review dimension**        | **01** | **02** | **03** | **04** |
| --------------------------- | ------ | ------ | ------ | ------ |
| G0 · Repository / authority |        |        |        |        |
| G1 · Source truth           |        |        |        |        |
| G2 · Closed decisions       |        |        |        |        |
| G3 · Bounded tasks          |        |        |        |        |
| G4 · Parent dispatch        |        |        |        |        |
| G5 · Dependency / isolation |        |        |        |        |
| G6 · Assigned proof         |        |        |        |        |
| G7 · Cost / closure         |        |        |        |        |

Green = PASS. Amber = FAIL caused by H01. All four failures in column 02 stem from the same underlying finding, not four separate defects.

All four packets have one coherent outcome and three actual tasks. Their task counts, source anchors, focused proof boundaries and serial child execution are proportionate.

## **8. Independent dispatch and integration**

The group register correctly avoids inventing dependencies between Changes that merely operate on the same application database.

Separate worktrees and build outputs. Independent construction lanes, serialized integration.

### **Task-level readiness**

| Change | T01                      | T02                             | T03                                   |
| ------ | ------------------------ | ------------------------------- | ------------------------------------- |
| 01     | Private lease wiring     | Phase ownership and regressions | Native specimen source + offline gate |
| 02     | Root custody settled     | **H01 correction required**     | Waits for T02                         |
| 03     | Physical server drainage | Bootstrap custody               | Focused verification                  |
| 04     | Relay/Worker lifecycle   | Bootstrap custody               | Focused verification                  |

The four Changes have disjoint application-source ownership. The DB package's preserved public interface means the other three Changes need not wait for its implementation.

The parent coordinators must preserve separate worktrees, local build outputs and test resources. Shared archive/register updates and joins remain serialized.

**First eligible implementation actions:** establish the commissioned implementation branch from verified main, create the corresponding Change worktrees, run the existing branch guard, and dispatch T01 for each commissioned ready lane.

## **9. Qualification boundary**

**Runtime construction**

01, 03, 04 ready; 02 after H01 correction.

**VER04 / DB10 native qualification**

Actual SQL effects, migration integrity, network failures and recovery. Separately authorized.

**G1 · Migration metadata recovery**

Physical equivalence and pinned generator-chain evidence outstanding.

**G2 · Release authority and capacity**

Effective ACLs, credential transition, connection envelope and occupied-platform admission outstanding.

The group register's capacity correction is valid. The dedicated PostgreSQL LISTEN client is outside the API pool. Three pools of two connections plus one LISTEN session imply seven application connections before reconnect overlap, rollout overlap, Temporal, monitoring and other consumers.

A proposed runtime role cap of six cannot be accepted on that basis. This is already correctly assigned to G2 and is not an additional readiness finding.

Individual source joins must not be represented as native database certification or authorization to activate new release credentials.

## **10. Final repository-ready disposition**

**Suggested persistence path:**

`work/changes/open/database-foundation/READINESS-REVIEW-01.md`

| Change    | Final verdict                       |
| --------- | ----------------------------------- |
| DBF-E1-01 | **READY**                           |
| DBF-E1-02 | **PLANNER-BLOCKED — DBF-E1-IR-H01** |
| DBF-E1-03 | **READY**                           |
| DBF-E1-04 | **READY**                           |

**Reviewed candidate:** `bd5f119bc97e341ca10c851e52da173f6bdd8993`

**Final reconciled main:** `3007917370da6080960cd77476a1e4d4ec6b017f`

**Review lifecycle:** Analysis completed; verdict delivered; persistence pending. No implementation commission granted.

**Evidence limitations:** This was a remote source and packet review. Local dirty worktrees, installed SDK internals and exhaustive local Git caller discovery were not independently inspected. Builds, typechecks, tests, SQL experiments, Temporal experiments and live operations were **NOT RUN**. No repository files or branches were mutated.

**Required re-review:** One targeted impact-based pass over H01, the affected API execution contract, T02, proof obligations and any affected group-register correction. Reuse the three unaffected READY verdicts and preserve M01–M03 and L01 as nonblocking dispositions.

The database foundation does not need another architecture committee for this batch. Correct the remaining LISTEN custody failure path and keep the implementation lanes moving.
