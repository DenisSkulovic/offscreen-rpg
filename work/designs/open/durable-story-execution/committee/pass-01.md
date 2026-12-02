# Independent architecture committee | FPC-D06 Durable Story Execution E1 | Pass 01

**Verdict: REVISE AND RE-DEFEND.** No Critical findings; three High findings block the selected execution-custody scope. The component-first architecture, authority separation, physical placement and bounded local native qualification route are supported in principle. Correct the three findings together; neither a new architecture nor an expansion into real campaign integration is required.

## 1. Review identity and disposition

| Field | Value |
|---|---|
| Repository | `DenisSkulovic/offscreen-rpg` |
| Integration and design branch | `main` |
| Reviewed candidate | `443beb71fb4599d5dc27e1e5d94a76150f0f714b` |
| Initial observed main | `9c39ebf31043a3167b98450eedaa52c60e055c49` |
| Last observed main during review | `82177263f3702a984392ae0ad5ffa8e7f063f849` |
| Dossier | `work/designs/open/durable-story-execution/` |
| Date | 2026-11-30 |
| Reviewer | Independent read-only architecture committee, pass 01 |
| Intended persistence | `work/designs/open/durable-story-execution/committee/pass-01.md` |
| Authorization | Review and artifact delivery only; no implementation, promotion, remote write or live mutation |

The candidate resolves to the requested commit. Initially main was one commit ahead, with D08 and session changes. At the final observed comparison it was 24 commits ahead, zero behind, with the candidate as merge base. The only observed D06 dossier change was the one-line D05 status refresh in `SEAMS.md`. The substantive D06 findings below refer to the frozen candidate, not a silently substituted current main. No applicable root or `.agents` rule change was identified in that comparison. D05's later acceptance is considered separately as convergence evidence. Neither local dirty paths nor unpushed branches were observable. The custodian must verify current HEAD and any further drift before persisting this receipt; the verdict must remain attributed to the frozen candidate.

### Disposition at a glance

| Area | Judgment |
|---|---|
| Need, cohesion and component-first boundary | Supported |
| Physical package/dependency placement | Supported |
| SQL authority and transaction architecture | Supported subject to H02 and H03 |
| Native execution identity and binding | Revise H01–H02 |
| Publication and historical replay | Revise H03 |
| Local native qualification and isolation | Supported as a design; not executed |
| Real D04/D02/D05/Core and player integration | Excluded, retained joint gates |
| Paid inference | Excluded, retained joint gate |
| Acceptance matrix | Substantively sound; amend discriminators for H01–H03 |

## 2. Basis, protocol and evidence limits

Applied the repository's `AGENTS.md`, `CHATGPT.md`, `.agents/rules/review-policy.md`, `.agents/rules/target-driven-renewal.md` (including mandatory independent committee and design-for-change), planning-artifact-quality standard, professional knowledge guidance, and session continuity guidance. Used the architecture-decision-space, durable-operations and testing-and-quality-evidence lenses for ownership, transactions, external ambiguity, change propagation and negative proof. The severity decision is consequence-based: Critical/High findings block affected scope; Medium/Low findings have durable dispositions and do not mandate another review.

Reviewed the selected design in `DIRECTION.md`, `INVESTIGATION.md`, `CUSTODY.md`, `EMBODIMENT.md`, `SEAMS.md`, `RECOVERY.md`, `COMPONENT.md`, `SCHEMA.md`, `PROOF.md`, `DEFENSE.md` and the custody/recovery specimens. The current component, schema, recovery, proof and defense sections govern the selected slice rather than the earlier conditional alternatives. Historical material and lengthy adjacent source/document outputs were reviewed selectively where connector output was truncated; this is a source-grounded architecture review, not an exhaustive audit of every transitive repository file. The concrete findings use directly inspected evidence.

Primary references are relative to the frozen candidate unless another revision is specified:

- [Frozen candidate](https://github.com/DenisSkulovic/offscreen-rpg/tree/443beb71fb4599d5dc27e1e5d94a76150f0f714b) and [D06 dossier](https://github.com/DenisSkulovic/offscreen-rpg/tree/443beb71fb4599d5dc27e1e5d94a76150f0f714b/work/designs/open/durable-story-execution).
- `packages/outbox/src/{schema,enqueue,relay}.ts`, `apps/worker/src/outbox/dispatch.ts`, `packages/db/src/transaction/validate-policy.ts`, `tools/db-migrations/src/registry/index.ts`, relevant manifests and `pnpm-lock.yaml`.
- `packages/foundation/temporal-runtime/src/{host,client}.ts`, `packages/domain/storyteller-developer/src/client-primitives.ts`, `apps/agent-worker/src/client/execution.ts`, `apps/agent-worker/src/config.ts`, `apps/agent-worker/src/runtime/daemon.ts`, `packages/ai/agent-core/src/missions/contracts.ts`.
- `infra/platform/temporal/namespaces.mjs`, `infra/verification/smoke/temporal/qualify.mjs`, `packages/db/test/database.integration.ts`.
- `docs/technical/platform/execution-and-delivery.md`, `docs/technical/storyteller/generation-and-publication.md`, relevant D01–D09 architecture and authority contracts, and the platform foundation evidence.
- [Durable Execution native qualification, 2026-11-29](https://github.com/DenisSkulovic/offscreen-rpg/blob/443beb71fb4599d5dc27e1e5d94a76150f0f714b/evidence/runs/2026-11-29-durable-execution-e1.md), [Worker Runtime receipt, 2026-11-29](https://github.com/DenisSkulovic/offscreen-rpg/blob/443beb71fb4599d5dc27e1e5d94a76150f0f714b/evidence/runs/2026-11-29-worker-runtime-e1.md).

No local tests, native calls, database transactions, builds or live qualification were performed by this reviewer. Author-reported abstract specimen results (10/10 and 19/19) are inherited design evidence, not independent test execution. A1–A8 remain NOT RUN. The review does not certify local infrastructure availability, installed binary/server identity, actual role grants, future migration output, current resource leases, or real product activation.

## 3. Independent reconstruction of the problem

The product is not merely a queue of text-generation jobs. It admits a player intention against an exact campaign frontier, may execute multiple steps with distinct effects, and must publish one coherent new scene only if authority remains valid. The browser may disappear, a process may die between a durable write and its response, native history may expire, and an external effect may have occurred without an acknowledgement. These are different uncertainties and cannot be collapsed into a boolean success/failure flag.

There are four separable facts:

1. A domain operation has been admitted and consumes a particular player intent/base.
2. A particular native execution is authorized to process that operation.
3. A particular logical effect, presentation or terminal result has acquired exact durable custody.
4. A particular coherent domain result has actually been published.

D04 owns the first and fourth facts; D06 owns the second and execution-side correspondence for the third. D02 owns actual document/workbench authority, D05 the profession and candidate interpretation, D03 provider/financial custody. Temporal owns native control flow, not any of these domain authority decisions. An outbox lease is temporary delivery coordination and cannot authorize a second logical effect. An exact native Run is an important fence but does not confer current permission or prove publication.

### Alternatives and economics

| Alternative | Independent assessment |
|---|---|
| HTTP submits directly to Temporal | Reject. Cannot atomically couple SQL admission and remote start, and browser lifetime cannot own recovery. |
| Extend legacy dispatcher and treat duplicate start as success | Reject for D06. Existing duplicate exception handling and topic-specific reuse do not establish exact Run, start descriptor or current domain eligibility. |
| SQL-only durable job state machine | Reasonable for the two-step fixture alone; poor fit for the intended multistep agent execution and would duplicate native control-flow capability already being developed. |
| Transactional SQL outbox + native Temporal + private custody | Selected approach is justified. Retains atomic admission, explicit cross-system uncertainty and native replay while fencing domain effects in SQL. |
| Separate scheduler or independently deployed execution service | Not justified now. Adds scheduling or RPC authority and operational complexity without resolving the fundamental cross-store ambiguity. |

The component-first slice is independently useful **if it proves a real admission-to-binding-to-effect-to-publication spine**, rather than reproducing the success path with permissive doubles. This is worth doing before all live counterparts are ready because the custody invariants and failure boundaries are difficult and independently falsifiable. It is not worth building a generic workflow engine or treating the fixed fixture as the product protocol. J1/J2 must replace or evolve fixture-specific contracts explicitly.

## 4. Blocking findings

### D6-AC-H01 | HIGH | Native identity codec rejects an already-qualified native Run class

**Evidence.** `COMPONENT.md` §2 states that all server IDs in the fixture are lowercase UUIDv4; the exact native route and delivery/receipt tuples contain externally allocated native identifiers, including `namespaceId` and `runId`. `SCHEMA.md` uses UUID columns for native identities. The actual native qualification receipt records Run ID `01a224b6-e8dc-7bca-9c46-5e5ade6204f5` and other native Run IDs with version nibble `7`. Existing `packages/domain/storyteller-developer/src/client-primitives.ts` deliberately uses a lowercase canonical UUID-shaped `RUN_ID` pattern without a v4 restriction; `acknowledgedRunId` applies that predicate.

**Consequence.** Applying the proposed universal UUIDv4 rule literally rejects valid Temporal Runs before binding or when encoding their durable evidence. Alternatively, individual implementations may silently exempt a field without a common contract. Either makes the selected real native component insufficiently determined. This is a demonstrated contract/evidence mismatch, not a prediction about all future Temporal versions. If the author meant only fixture-generated IDs, that qualification is currently missing from the contract.

**Required correction.** Separate locally generated operation/mission/scene/invocation/delivery/reservation identities from externally issued native identity classes. State their actual accepted lexical/semantic domains consistently in `COMPONENT.md` and `SCHEMA.md`; preserve native values exactly, never generate substitute IDs or equate syntactic validity with authorization. Align the pure and Node boundary codecs and native verification.

**Closure evidence.** A1 and A6 explicitly accept the recorded native v7 Run representation unchanged, retain strict locally minted UUIDv4 semantics, and reject malformed IDs and syntactically valid but wrong native identities by exact binding. Show the corrected namespace/Run tuple and receipt propagation through SQL and native qualification. No new identity abstraction is required.

**Disposition:** blocking, D06 component/schema/native proof owners.

### D6-AC-H02 | HIGH | Native binding can lack a preceding durable start reservation

**Evidence.** `SCHEMA.md` §1 permits an initialized unbound execution at `start_count = 0`. Its bound-row constraint requires sticky positive evidence, candidate Run equality and a binding before deadline, but does not require `start_count > 0`. Its §3 dispatch/bind algorithm and `RECOVERY.md` §2 step 4 permit binding from positive exact native observation with current eligible authority without an explicit prior durable reservation predicate. The recovery specimen, by contrast, requires `self.count` in `bind`; the earlier custody specimen requires the arm. This is an important invariant in the specimen that is not carried through the selected normative SQL/transition contract.

**Counterexample.** Initialize the exact execution row with zero reservations. Before the relay reserves a start, a matching native Workflow appears in the admitted namespace (for example via a direct test/operator start or a composition defect), with matching ID/type/queue/descriptor. The relay observes it, records sticky positive evidence, and verifies its first event. Current authority and deadline pass. On the written predicate the row can be bound; the first Activity sees the exact bound Run and can proceed. The reservation protocol was never exercised for this operation. This is not an assertion that ordinary player access can start that Workflow; it shows that route identity and current domain eligibility are not a substitute for the selected per-operation start authorization.

**Consequence.** The foundational claim that a native attempt follows durable reserved intent is not guaranteed. The current matrix could pass wrong-Run negatives while missing a correctly shaped but unreserved native Run. Native duplicate rejection cannot fix this absence of causal custody.

**Required correction.** Make a prior durable reservation for the immutable descriptor indispensable to binding, including the SQL bound-state invariant and transaction-local gate. Define the disposition of matching positive observation at zero reservations so it cannot lead to binding, a new effect, a fresh start through an unsafe negative observation, or a fabricated successful handoff. Preserve exact durable obstruction/authority recording and lease-conditional ACK semantics. Do not require impossible proof of a confirmed local RPC acknowledgement for lost-ACK reconciliation: a durable reservation can exist while its original process's one-use permit is lost. No request-ID override or new scheduler is needed.

**Closure evidence.** Add A3 and A6 discriminators: matching real native Run observed with zero durable reservations cannot bind, execute or publish; a valid prior reservation with lost response can reconcile the exact native Run without another authorized Run; an uncertain reservation commit does not restore a local send permit; fresh relay/reconciler state recovers from durable evidence, not a retained in-memory flag. Include stale observation, current row/version and late-send cases. Assert durable row state, actual effect count and ACK disposition, not just an error return.

**Disposition:** blocking, D06 recovery/schema/native proof owners. No production exploit or implemented defect is claimed.

### D6-AC-H03 | HIGH | Historical publication replay does not unambiguously preserve authentic invocation provenance

**Evidence.** `COMPONENT.md` §3 distinguishes normal publication (actual verified bound native context) from recovery publication (fresh one-use permit); it allows historical same-result replay before live frontier checks after exact owner/custody checking. `SCHEMA.md` §3.6 directs historical exact published receipt lookup first and states that it precedes mode/freshness checks. The two texts do not unambiguously distinguish the immutable authentication/provenance of the invoking origin from current mutation eligibility and fresh recovery-permit admission. The latter must be bypassable for historical read-only replay; the former must not be.

**Counterexample.** Run A publishes result R, then a different/unbound Run B invokes the publication path using the exact stored R/reference. If historical receipt resolution is performed on argument and stored-row correspondence before checking actual native context, B can receive A's completion receipt. There is no duplicate scene in this example, but the wrong native execution acquires an authoritative-looking success/receipt. A passed argument matching SQL is not proof of actual Activity origin. The ambiguity also affects whether revoked authority may receive a receipt and whether a superseded recovery invocation is being treated as an authenticated read-only observation or as a mutation.

**Consequence.** Exact execution-to-result correspondence, current disclosure authority and truthful native completion can be lost even when publication idempotency is intact. This is an unresolved ordering contract, not evidence that the author intended a bypass or that any existing implementation leaks data.

**Required correction.** State a single authoritative ordering for publication and historical receipt retrieval. Verify immutable authentic native origin for the native entrypoint, and trusted recovery/receipt-only entrypoint provenance plus the applicable current safe owner/custody disclosure predicate before returning historical success. Only then may historical same-result replay bypass the live frontier and mutation-phase/fresh-permit gates. Historical replay must never imply restored mutation permission. A caller-supplied mode, Run ID, exact result reference or old persisted reservation is not sufficient. Clarify the safe handling of a revoked owner versus the retained durable published fact. Keep publication authority in the same owner transaction and preserve exact historical replay after head advance.

**Closure evidence.** Extend A5/A6 to test already-published R replayed by the actual bound Run A after a later scene, and by actual wrong/unbound Run B, wrong namespace/type/context and a foreign/revoked disclosure case. Include exact historical lookup from the appropriate trusted recovery/receipt-only path, while a superseded/unknown recovery permit cannot mutate. Verify no second scene, no misleading success for an unauthorized origin, and unchanged original receipt/version. These must reach the historical branch, not merely fail an earlier malformed-input decoder.

**Disposition:** blocking, D06 component/schema/publication proof owners. This is a residual ambiguity in the otherwise useful author correction AD-H03; it does not reopen the selected publication-only recovery approach.

## 5. Physical architecture and authority assessment

### Package and process boundaries

The selected workspace `@offscreen/story-execution` under `packages/domain/story-execution` is cohesive: private execution identity, receipts and managed persistence, not a new domain/game authority. Pure contracts, schema declarations and private server code are appropriate separate surfaces. Keep database and Node dependencies out of the workflow bundle. The existing workspace glob accommodates the package. Explicit fixture profile/queue/workflow name and a separately admitted local qualification entrypoint under `apps/agent-worker` avoid changing the ordinary `synthetic-e1` / `agent-worker-e1-v1` runtime. The actual Worker manifest and configuration confirm that provider/DB/outbox composition cannot simply be presumed present. The new dependency and artifact closures must be explicit, not imported through an existing synthetic default.

The existing host lifecycle supports one active worker generation with a stop/termination boundary; unknown quiescence is not permission to overlap or close a borrowed native connection. Keep that owner rather than wrap another generic runtime. `createClientConnection` supports explicit transport configuration and borrowed-handle ownership; the client-only foundation does not grant this workload native qualification. The existing exact-run developer helpers provide precedents, not a suitable wholesale import: their profile/mission validation and full-history retrieval differ from the D06 narrow start verification.

### SQL and transactions

The three table families are justified by different cardinality and lifecycle: one immutable execution binding plus bounded mutable dispatch control, many logical invocation receipts, and one monotonic terminal/result chain. The execution row is a private fence; it is not an alternative public operation table. Scoped internal composite foreign keys, uniqueness, byte/digest equality, explicit paired-nullability and monotonic transitions are appropriate. The separate real fixture authority must enforce its own admission/base/choice/grant/scene rows. No synthetic production D04 tables or external fake FKs are needed. Real scope FK and migration compatibility remain J1.

Actual outbox source already has a compact notice identity and an enqueue operation using the caller's transaction. The old relay uses raw `database.db.transaction` and ACK lacks the selected lease-expiry/affected-count semantics. The new managed claim/ACK path in the existing outbox owner is therefore justified, while preserving old callers. An outbox lock must not be held across authority locks or RPC. The selected owner/campaign/operation/execution/invocation/delivery/effect-stage lock direction is coherent for the fixture; real D02 grant/stage and D03 financial lock orders are not established by that fact. Managed worker/read-committed/no implicit retry and the selected bounded transaction budgets fit the actual policy validator.

Crucially, transaction-local reservation and settlement can establish one logical fixture effect despite overlapping Activity attempts. An actual external effect cannot be assigned that property merely because this fixture settles in SQL. Immutable presentation and terminal references prove correspondence; they must represent observations actually returned to the Workflow, not just rows that happened to be present in a database. Body, seal and result remain a monotonic exact-byte chain. Publication checks current authority and complete exact saved result under the owner lock; unknown COMMIT requires authoritative primary re-read, not a new publication identity. H02/H03 strengthen these guarantees at their respective boundaries.

### Temporal and external dependency evidence

The candidate lockfile/manifests pin `@temporalio/client`, activity and worker 1.24.0, `@grpc/grpc-js` 1.14.4, `drizzle-orm` 0.45.2, `drizzle-kit` 0.31.10 and `pg` 8.23.0. Independently inspected tagged Temporal source:

| Source, version 1.24.0 | Relevant observation |
|---|---|
| [`workflow-client.ts` L1556–1650](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/client/src/workflow-client.ts#L1556-L1650), blob `3be6eab67244712854172b58f3706b783050c027` | Fresh `randomUUID()` request identity unless internal override; `ALREADY_EXISTS` becomes typed duplicate, not a verification of exact Run/start. Native start forwards conflict/reuse/retry arguments. |
| [`connection.ts` L180–185](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/client/src/connection.ts#L180-L185), blob `eedd70a4994bfa8fceeb10504e406d0408de9edb` | Default retry interceptor unless supplied explicitly; verify effective channel cap and disabled retries, not merely a configuration object. |
| [`activity/src/index.ts` L170–233](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/activity/src/index.ts#L170-L233), blob `9cc53d62b02e288161f7b1c2a6127dab66d4aa1e` | Native context exposes Activity ID/type/attempt and optional workflow execution/namespace/type. Namespace UUID is not simply supplied by Activity context; establish it through trusted admitted configuration. |
| [`payload-converter.ts` L396–423](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/common/src/converter/payload-converter.ts#L396-L423) | Default JSON payload codec uses stringify/parse. Decoded equality alone does not demonstrate exact canonical raw bytes. |

The start horizon, bounded reservation count, separate bind horizon, backoff, permanent park and sticky positive evidence are coherent. They bound attempts without promising exactly one physical start forever. Explicit no Workflow retry/reset/continue-as-new/replacement Run is appropriate to the selected scope. Native exact first-run verification and an initial gate must not follow the latest Run implicitly. Activity attempts may differ while the logical invocation remains fixed. No timeout or browser closure constitutes rollback of an external effect. The intended native publication/recovery distinction is supported after H03.

The dossier selects Temporal server 1.32.2/chart 1.8.0 and PostgreSQL 18.7 for its native qualification target. These are design pins, not independently observed installed versions or a live server attestation. Actual server/SDK/native wire behavior, generated migrations and target versions remain assigned proof. Source inspection does not replace those checks.

## 6. Fixture fidelity, resource ownership and lifecycle

The revised selected fixture is sufficiently realistic in its authority *shape*: original operation and exact captured base, actual offered choice, admission/outbox atomicity, scoped owner/campaign/operation locks, current grant/epoch checks, real SQL read/stage custody, ordered presentation evidence, body/seal/result and actual owner scene publication. Two logical invocations and a single continuation are sufficient to test those invariants. It is not a D02 Library implementation, a D05 creative mission or a real D04 adapter. The authority port must be mandatory and must fail closed; an allow-all fallback would invalidate the selected component qualification.

I support the author decision to qualify locally using a fresh dev Temporal namespace and exclusive disposable PostgreSQL rather than require a new DER Pod/profile/image first. Existing `createQualificationNamespace` and `assertQualificationNamespaceAdmission` establish strict namespace creation, process-local admission and target re-verification; the prior runner uses `127.0.0.1:7233`, one-day retention, journals creation intent and avoids arbitrary caller-supplied namespace. The DB integration harness requires an explicitly operator-confirmed disposable loopback `offscreen_db_test`. D06 must prove the combined runner's actual new roles/lease/DB identity and cleanup rather than treat those precedents as authorization.

The previous Durable Execution receipt established 5/5 native probe, 29/29 Core cases, 28/28 trace spans and 147 custody journal records, including a same-Run worker replacement case. It does not establish D06's SQL/Temporal handoff. The Worker Runtime receipt records bounded source acceptance and an interrupted native matrix: admission/lean-cold passed, normal failed at `agent-exec-lease`, other cases not run. Existing lease and artifact discrepancies are not erased by this design. E1's local proof deliberately avoids depending on that ordinary Pod admission route; real deployment remains gated. The fixed fixture has no provider credentials/calls, no ordinary activation, no production D04/D02 adapter and no real player route. These are enforceable exclusions, not optional conventions.

A canonical additive migration for the isolated private D06 tables can be acceptable while the fixture's owner tables remain separate and the real execution path stays inert. Check registry addition, emitted SQL and snapshot/journal, exact constraints, migration role and runtime permissions, and old-source compatibility. The absence of production D04 FK is safe only while no real authority path is activated. A future real consumer must not silently reuse the fixture namespace/codec or treat historical fixtures as live player operations.

## 7. Cross-design convergence

| Design / foundation | Independent disposition |
|---|---|
| D01 document versioning | Reuse immutable revision identity via D02. Local D06 does not own document content/heads and cannot establish D01/D02 origin recovery. |
| D02 Library and Workbench | Real authority port includes running/result-ready and custody-only boundaries, current grants, stage, and external origin lifecycle. The SQL-only fixture demonstrates transaction shape, not substitutability for the real adapter. J1 retains real grant/phase/lock/adoption mapping and proof. |
| D03 Inference | Financial lock `714092631`, exclusive paid authority and unresolved-send custody are separate from story locks. No funded invocation, reserve or settlement in E1. J4 requires a jointly defensible exact eligibility and liability path, not timeout-based release or blind replay. |
| D04 Campaign and Scene Authority | Proposed one operation per base, reserved mission/scene IDs, owner/client operation key, active frontier and public receipt. D06 consumes authoritative admission; it does not create another admission or public state machine. Held/uncertain preserves the consumed choice. Real adapter and public projection require J1. |
| D05 Storyteller Mission | Frozen candidate describes the isolated component before its later closure. D05 owns prepared mission/candidate interpretation and exact observation semantics, not Workflow orchestration. J2 real typed recipe, native Activity correspondence, exact release/capture and immutable observations remain indispensable. |
| D07 player integration | M1 requires real authenticated opening plus at least two continuations, with publication, recovery and browser reload/history. D06 opening plus one fixture continuation cannot claim M1. M2/M3 are separate funded goals. |
| D08 authenticated API/web | Later observed defense is a nondurable authenticated read/compute lane in existing game-api composition, not a D06 dependency. No shared direct Temporal start or premature player route. |
| D09 operation admission/delivery | Same-key PUT and GET derive D04 operation identity and authoritative receipt. Private D06 phases and native status do not create a public second version. Timeout after invocation is not proof of failure; polling is observation, not an execution permit. |
| DBF, Worker Runtime, DER | Use managed DB ownership, explicit native resources and artifact/lease checks. Local qualification does not inherit or replace production/Pod profile, actual role/capacity or native matrix gates. |
| Player Experience successors | Scene/choice presentation follows committed D04/D05 data. No visual or streaming consumer may turn workflow progress into canon. |

### Later D05 convergence observed, not part of the frozen candidate

At last observed main `82177263f3702a984392ae0ad5ffa8e7f063f849`, D05's isolated component is accepted and archived, accepted source `7763ad3e6185810e7ad457daa917828b6b09405e`. See [D05 acceptance](https://github.com/DenisSkulovic/offscreen-rpg/blob/82177263f3702a984392ae0ad5ffa8e7f063f849/work/designs/archive/storyteller-mission/ACCEPTANCE.md) and [actual named entrypoint](https://github.com/DenisSkulovic/offscreen-rpg/blob/82177263f3702a984392ae0ad5ffa8e7f063f849/packages/storyteller/src/narrative-v1/index.ts). Its receipt records ST-A1–A9 satisfied, assembled 226/226 package proof and corrective 25/25 preparation-ceiling proof. The source provides `getNarrativeRelease`, `prepareNarrative`, `interpretNarrative` and exact DTOs; it does not implement native real Storyteller execution. ST-J1–J4 remain held. The 256 KiB preparation limit and 64 KiB body guard illustrate why the fixture's small fixed tuples are not a real D05 ABI. D05 landing strengthens the evidence for the successor seam but does not require changing this review's component boundary or accepting J2 prematurely. The one-line D06 `SEAMS.md` status refresh is compatible, not ratification of the frozen candidate.

## 8. Independent design-for-change assessment

The test is whether a credible change can be absorbed at its proper owner without corrupting existing identity or requiring coordinated rewrites of unrelated responsibilities. The following are scenarios derived from actual product direction and platform dependencies, not additional E1 acceptance requirements.

| Change scenario | Stable responsibility/interface | Data, authority, dependency and deployment consequences | Disposition |
|---|---|---|---|
| Fork a campaign at an earlier published scene | D04 admits new child operations; D06 fences each distinct operation; D01/D02 preserve immutable revision identity | Forks may share immutable origin references, but must not copy native execution bindings, outbox leases, invocation permits or financial custody. New operation/mission/scene identities and a fresh scoped frontier are required. Prove child isolation and old receipt integrity. No need for a fork-specific D06 scheduler. | Safe deferral to domain successor/J1 |
| Add reroll or regeneration on a previously consumed choice | Current operation/mission/Run relationship remains immutable | The existing one-operation-per-base rule and one-Run fence cannot simply be relaxed. D04 would need a new explicitly authorized operation/generation relation and replacement eligibility; D06 would need explicit generation fencing and retained tombstones. Financial liabilities remain attached to original invocations. Deploy compatible changes with old histories still readable. | Correctly excluded; do not model future replacement Runs in E1 |
| Mount more Library sources or revoke a shared-source grant mid-execution | D02 owns grants/content/stage; D06 preserves capture and exact logical effect identity | Real capture evolves to richer view/release/grant tuples. External origin access occurs outside locks with durable reservation and final reauthorization, not the fixture's SQL-only settlement. Current owner/grant/frontier is checked before effect/publication, while historical immutable result remains a fact. J1 must reconcile lock hierarchy, disclosure and recovery. | Real adapter gate, not evidence that fixture lacks current-scope fidelity |
| Introduce richer typed Storyteller capabilities and larger private bodies | D05 owns prepare/interpret and release identity; Core owns native typed loop; D06 owns durable observation/result correspondence | Fixed ordinal/capability constraints and fixture preparation/body limits cannot accommodate the actual recipe without versioned adaptation. Preserve old encoding/identity; widen or add versioned representations deliberately; prove workflow bundle/import closure, actual tool observations, refusal cases and old receipt readability. No generic dynamic tool registry belongs in custody. | M01, J2 |
| Replace Worker bundle during an outstanding execution, or recover after native history retention | D06 retains immutable execution descriptor and logical results; Temporal owns replay; runtime owner controls artifacts | New bundle/release/queue compatibility must be explicit. Preserve the compatible artifact for active histories or drain them; never treat a caller's asserted digest as deployed identity. Expired history cannot clear SQL identity or permit another Run. E1 proves controlled replacement with the same admitted artifact, not arbitrary rolling upgrades. | M02, J2/deployment successor |
| Enable real funded inference and settlement ambiguity | D03 owns reserve/send/settle, D06 owns invocation correspondence, D04 publishes | Introduce exact funded eligibility without nested incompatible locks or pretending the fixture effect is a provider receipt. Durable unresolved send remains a liability even if native execution expires. Actual credentials, provider request idempotency, ledger and paid authorization need independent proof. | J4, excluded from E1 |
| Multiple clients reconnect, or presentation becomes live/streamed | D09 reads authoritative domain receipt; D04 owns public state/version; D06 private execution receipt is not a UI protocol | Browser reload, session changes, streaming and polling do not authorize a new operation or expose private intermediate content. Shared play would evolve D04 owner/membership policy and current disclosure; D06 receives that authority through a real adapter. Actual UI and network projections remain independently deployable. | J1/J3; no speculative SSE subsystem in E1 |

**SOLID and proportionality.** SRP supports execution custody separate from admission, document authority, authoring, financial liability and transport. DIP supports a mandatory, narrow transaction-local authority port rather than repository imports or a permissive fallback. ISP supports pure workflow-safe contracts versus private managed persistence and a dedicated qualification entrypoint. LSP is the main caution: a SQL-only fixture cannot stand in for the real D02 external effect lifecycle merely by sharing an interface. OCP favors explicit versioned codecs and locally evolvable authority adapters rather than general-purpose runtime reflection or speculative abstraction. The fixed first component is justified because the stable invariants are not fixed narrative content; M01 explicitly records the costs of evolving the representation.

## 9. Acceptance matrix audit

The matrix is a credible architecture-level proof allocation, subject to the blocking discriminator amendments below. At this stage the absence of implementation/native evidence is expected; it does not by itself block defense of a corrected architecture. All listed proofs are NOT RUN by this committee.

| Gate | Independent proof judgment and required discrimination |
|---|---|
| A1 | Strict canonical codecs, field/size limits, deterministic exact bytes and dependency closure. Amend H01: local UUIDv4 and actual native ID domains are distinct. Include equal-looking but wrong identity, malformed and noncanonical inputs, forbidden fixture/provider imports. |
| A2 | Real managed migration and outbox proof: actual generated SQL/snapshot/journal, paired nullability, unique/FK scope, legacy compatibility, admission rollback, competing claimants and stale/expired ACK affected count. Do not substitute schema inspection for PostgreSQL enforcement. |
| A3 | Durable dispatch and recovery proof must distinguish zero reservation from a durable uncertain/acknowledged reservation, sticky positive vs stale negative, exhaustion/park, inactive owner, lease loss and committed handoff. Amend H02. Verify durable state plus no unintended effect, not just branch coverage. |
| A4 | Real fixture SQL custody: overlapping attempts on one logical invocation, exact replay or mismatch, durable reservation/settlement/presentation, stale grant/base refusal and actual returned observation correspondence. A DB row alone is not evidence that a Workflow observed a tool result. |
| A5 | Actual owner scene mutation under current authority, exact body/seal/result chain, rollback and lost commit response, publication-only recovery bounded permit, no second scene. Amend H03 to exercise the already-published branch with wrong native provenance and current disclosure checks. Historical replay after a newer head is a necessary positive case. |
| A6 | Native fixture qualification in the actual admitted namespace: first event/chain, canonical argument evidence, exact Run and artifact, bounded transport calls, accepted lost-start ACK, duplicate handling, no unbound Activity effect. Amend H01/H02/H03 with actual native IDs, a matching unreserved native Run and wrong origin reaching historical lookup. Count real submissions, not retry configuration alone. |
| A7 | Native interruption/recovery: same Run and same artifact across controlled replacement, actual Activity retry following interrupted/lost response, retained result after terminal fence, exact recovery-only publication and no new logical effect. An injected missing-history branch is not evidence of actual retention expiry; do not report hard OS/process death or image upgrade as covered. |
| A8 | End-to-end fixed opening and one valid continuation with original choice/base, durable correlated receipts, actual owner scene, exact retry counts, no paid calls, cleanup and old synthetic compatibility. Verify unauthorized/stale cases against actual owner rows; this is fixture completion, not the player M1 milestone. |

### Joint gates remain real gates

- J1: actual D04/D02 authority, scope/FK, current grants, phase, ownership, lock hierarchy, receipt projection and real adoption. No live domain activation before it.
- J2: actual D05 preparation/release, typed Core recipe, native Activity/tool observation correspondence, real artifact closure and applicable deployment/native proof. The now-landed D05 isolated component is a prerequisite, not this integration proof.
- J3: real D07/D08/D09 authenticated player path, opening plus at least two continuations, polling/reload/history, exact publication and recovery. Ordinary profile, role and deployment requirements remain.
- J4: actual D03 exclusive funded authority, exact eligibility/settlement and unresolved-send custody plus explicit paid-operation authorization. Not part of E1 qualification.

Proof economics: reuse bounded existing native/DB runners, retain one ownership context and explicit resource budgets, avoid rebuilding full Pod matrices for this isolated component. For each injected failure specify where the actual durable effect occurred, where the response was lost, and which observed counter/receipt proves the negative. Do not shorten the real qualification horizons merely to fit a suite; distinguish virtual/abstract time tests from actual native evidence. Separate cleanup success from functional success and record incomplete cleanup. The candidate's proposed bounded suite and per-scenario deadlines are planning budgets, not measured durations.

## 10. Nonblocking findings and durable dispositions

These findings do not block corrected E1 and must not trigger another committee pass by themselves. Destinations refer to the relevant current dossier/technical owner; this reviewer does not edit them or commission successor work. Transfer enduring constraints to code-adjacent/canonical ownership at normal promotion and closure, not just to this receipt.

| ID | Severity | Evidence, consequence and recommendation | Durable disposition |
|---|---|---|---|
| D6-AC-M01 | Medium | `COMPONENT.md` fixed two invocations, fixture-specific tuples and small preparation/body caps versus D05 actual richer DTO and 256 KiB preparation limit/64 KiB body guard. D06's protocol is reusable, not a drop-in real agent ABI. A versioned evolution/migration and tested adapter are likely necessary. Do not broaden E1 into a generic registry. | D06 `SEAMS.md`/`COMPONENT.md`, eventual component README and D05 integration owner; J1/J2. Carries the substance of AD-M01. |
| D6-AC-M02 | Medium | Exact-run developer helper retrieves history and compares parsed mission semantics; SDK default converter parses JSON. Actual first-event evidence, raw canonical payload and effective transport limits require care. Keep bounded first-event retrieval, explicit Run handle, no follow-runs, chain checks, actual artifact admission independent of asserted digest, and test same decoded value with noncanonical raw encoding. | D06 `RECOVERY.md`/`PROOF.md`, runtime qualification owner, A6. This is elaboration of selected proof, not another native architecture. |
| D6-AC-M03 | Medium | Private park/held/uncertain and publication status differ from public operation receipts. Keep one stable internal reason/disposition mapping and version idempotency; classified refusal or timeout must not become fabricated public terminal success or release a choice. Exact published fact remains absorbing. | D06 component authority mapping and D04/D09 seam, J1. Complete exact status mapping in normal source planning. |
| D6-AC-M04 | Medium | Abstract recovery specimen uses modeled state, not actual in-flight RPC, process-local admission, SQL COMMIT or native history. Current local profile and 30-minute proposed suite are not hard-loss or multi-instance deployment certification. Use actual response-loss injection, fresh relay state and exact durable counters; preserve native versus synthetic evidence labels. | D06 `PROOF.md`, A3/A6/A7; Worker/DER native/deployment owners for excluded hard-loss/scale. Carries AD-M03. |
| D6-AC-M05 | Medium | D06 declaration and managed policy fit observed versions, but actual Drizzle/PG output, bytea, collation, nullable checks, grants and migration compatibility remain unknown. Qualification requires actual target and generated SQL, not assumed equivalence. | D06 `SCHEMA.md`/`PROOF.md`, DBF and migration owner, A2. Carries AD-M02. |
| D6-AC-M06 | Medium | The selected fixture's fixed `continue.v1` may recur across scenes. Crossed-choice proof must vary the captured base/scene and original offer, even when the choice key text is identical. This proves scope correspondence, not general choice-identity design. | D06 fixture proof A4/A8; actual D04 choice/offer semantics J1. |
| D6-AC-L01 | Low | Historical direction/embodiment alternatives mention conditional real integration or earlier host arrangements. The later selected component/defense supersedes these. Retain decision history while keeping current route explicit at README/front matter. | D06 documentation owner; normal consolidation/closure, not a gate. Carries AD-L01. |

No new Critical finding is established. The author defenses of AD-H01 (local host scope), AD-H02 (exact relative choice and owner fixture) and AD-H04 (inactive unbound park/ACK) are supported at architecture level. AD-H03's normal-versus-recovery mutation permit separation is supported, subject to D6-AC-H03's historical-provenance ordering. No finding requires adding actual D01/D02/D03/D04/D05/Core product functionality to this first component.

## 11. Committee decision and next permitted action

**REVISE AND RE-DEFEND**, bound only to `443beb71fb4599d5dc27e1e5d94a76150f0f714b`.

| Severity | Count | Effect |
|---|---:|---|
| Critical | 0 | None identified |
| High | 3 | Block defense of the selected D06 scope |
| Medium | 6 | Durable dispositions, not independent review gates |
| Low | 1 | Normal documentation consolidation |

The author should correct D6-AC-H01–H03 in one coherent dossier batch, reconcile their actual owning contracts and proof discriminators, and submit an exact corrected SHA for focused pass 02. Reuse unaffected affirmative evidence and review only correction impact, affected regressions, and material intervening drift. Do not broaden the component, restart investigation or demand J1–J4 completion to close these findings. After a successful independent defense, owner ratification and canonical promotion remain separate; implementation readiness and commission are not granted here.

**Read-only handoff:** this is the complete committee verdict for custodian persistence. No repository write, live action, paid call, canonical contract promotion, Change commission, or native execution has been made. Both the frozen and last-observed branches lacked the intended pass-01 path when checked. Verify that remains true, check local dirty paths and candidate ancestry, preserve all parallel edits, add only this receipt, and keep the frozen review SHA in its content. A subsequent change in main does not change this verdict's provenance. Any material D06 drift requires separate impact assessment before relying on the verdict for a corrected candidate.

Proposed session continuity entry (not persisted): `FPC-D06 independent architecture pass 01 at 443beb71fb4599d5dc27e1e5d94a76150f0f714b: REVISE AND RE-DEFEND, 0 Critical / 3 High / 6 Medium / 1 Low. Blockers: native ID domain, prior durable reservation at native binding, historical publication invocation provenance. Component boundary supported; A1–A8 NOT RUN; J1–J4 retained. Correct H01–H03 and submit focused exact-SHA pass 02. Later D05 isolated acceptance observed at 82177263f3702a984392ae0ad5ffa8e7f063f849; no real integration acceptance inferred.`
