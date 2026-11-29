# **Worker Runtime E1 | Independent readiness review**

## **1. Verified review baseline**



Revision verified

Read-only



Repository: [DenisSkulovic/offscreen-rpg](https://github.com/DenisSkulovic/offscreen-rpg?utm_source=chatgpt.com)

| Reference                                                                                                                                              | Verified revision |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| [Current main](https://github.com/DenisSkulovic/offscreen-rpg/commit/2ffe95eb03f166eb3c5502bab7d501f169f25cab?utm_source=chatgpt.com)                  | `2ffe95eb03f1`    |
| [Durable Execution integration](https://github.com/DenisSkulovic/offscreen-rpg/commit/c991cc74a7805f9ada418cdef1bb2da586ef0be7?utm_source=chatgpt.com) | `c991cc74a780`    |
| [Observability E2 integration](https://github.com/DenisSkulovic/offscreen-rpg/commit/8a0ae4c9eaf972a74f2a6d08fcc60c36a9c79f35?utm_source=chatgpt.com)  | `8a0ae4c9eaf9`    |
| Defended architecture baseline                                                                                                                         | `b594e5f9028f`    |

**Review candidate:**\
`2ffe95eb03f166eb3c5502bab7d501f169f25cab`

The two integration branch revisions match the revisions named in the Worker Runtime shared source map.

The review applies the current repository's severity policy, dependency-readiness distinction and independent packet-review standard. Architectural acceptance is inherited; implementation readiness, commission, dependency satisfaction and native qualification remain separate decisions.

## **2. Change dependency structure**

Declared construction dependencies, not execution authorization or readiness verdicts.

The [group register](https://github.com/DenisSkulovic/offscreen-rpg/blob/2ffe95eb03f166eb3c5502bab7d501f169f25cab/work/changes/open/worker-runtime/README.md?utm_source=chatgpt.com) correctly separates application construction, dormant artifact/render construction, deployment ownership and joint native qualification. In particular, Change 05 retains the atomic activation boundary rather than fragmenting resource ownership across parallel implementers.

The selected resource policy remains 256/512 MiB request/limit, with 384/768 MiB as a conditional fallback, not an automatically permitted increase.

## **3. Individual readiness verdicts**

Ready, dependency-gated

# **2 / 6**

Planner-blocked

# **4 / 6**

Critical findings

# **0**

| Change                         | Verdict         | Finding           |
| ------------------------------ | --------------- | ----------------- |
| WR-E1-01 · Host observation    | READY (gated)   | DE integration    |
| WR-E1-02 · Workload bundle     | PLANNER-BLOCKED | H01               |
| WR-E1-03 · Process/client      | READY (gated)   | 01/02 integration |
| WR-E1-04 · Artifact/render     | PLANNER-BLOCKED | H02               |
| WR-E1-05 · Owned activation    | PLANNER-BLOCKED | H03, H04          |
| WR-E1-06 · Joint qualification | PLANNER-BLOCKED | H04               |

**Overall assessment:** the implementation decomposition is sound. Four localized packet corrections are required. None requires architectural reconsideration, a new design dossier or an additional native experiment.

## **4. Blocking findings**

**WR-E1-IR-H01**

High

**Incomplete AI SDK peer-pin composition**

Affects WR-E1-02 · T01/T03 · PROOF

The selected application manifest does not fully establish the pinned plugin dependency closure it is subsequently required to verify.

The actual [Agent Core manifest](https://github.com/DenisSkulovic/offscreen-rpg/blob/2ffe95eb03f166eb3c5502bab7d501f169f25cab/packages/ai/agent-core/package.json?utm_source=chatgpt.com) and [lockfile](https://github.com/DenisSkulovic/offscreen-rpg/blob/2ffe95eb03f166eb3c5502bab7d501f169f25cab/pnpm-lock.yaml?utm_source=chatgpt.com) establish these dependencies:

| Dependency                        | Existing exact version | 02 manifest assignment |
| --------------------------------- | ---------------------- | ---------------------- |
| Temporal Workflow/Worker/Activity | 1.24.0                 | Present                |
| Vercel Temporal plugin            | 2.0.0                  | Present                |
| AI SDK provider                   | 4.0.39                 | Present                |
| AI SDK                            | 7.0.183                | Missing                |
| AI SDK MCP                        | 2.0.66                 | Missing                |
| long                              | 5.3.2                  | Missing                |
| protobufjs                        | 8.7.1                  | Missing                |
| zod                               | 4.6.7                  | Missing                |

The Vercel plugin declares several of these as peers. A workspace dependency on Agent Core does not itself guarantee that the application resolves the identical plugin peer environment.

The [successful offline specimen](https://github.com/DenisSkulovic/offscreen-rpg/blob/2ffe95eb03f166eb3c5502bab7d501f169f25cab/work/designs/open/worker-runtime/probe-prebuilt-bundle.mjs?utm_source=chatgpt.com) executed from Agent Core's already-established dependency environment. Its installed-version traversal cannot simply be assumed equivalent in the new application workspace.

**Material consequence:** plugin configuration and Workflow execution may resolve different dependency instances or versions despite matching the top-level plugin version. Alternatively, the required installed-pin receipt may fail.

**Required correction:** explicitly assign the existing exact peer pins to the application composition, reconcile the importer against the existing resolved plugin environment, and verify the actual plugin dependency resolution used by the application and bundled Agent Core. Do not upgrade packages or add application MCP capabilities.

This is a manifest and proof correction, not an SDK architecture decision.

**WR-E1-IR-H02**

High

**Immutable image collision admission compares insufficient identity**

Affects WR-E1-04 · T02 · PROOF · downstream receipt contract

The packet requires an immutable agent image reference and prohibits overwriting an existing conflicting node mapping. However, T02 permits a pre-existing node mapping with the same host configuration identity.

The actual [Kind image loader](https://github.com/DenisSkulovic/offscreen-rpg/blob/2ffe95eb03f166eb3c5502bab7d501f169f25cab/infra/images/distribution/kind-image-loader.mjs?utm_source=chatgpt.com#L531-L625) distinguishes configuration, manifest and target digests. `ensureKindImage()` treats a differing `targetDigest` as requiring import.

**Material consequence:** the proposed precheck can admit an existing same-config/different-target reference that the generic loader subsequently replaces. That violates the selected immutable artifact contract.

**Required correction:** define `digest` using the actual existing loader's identity representation. Require exact admitted target equality for every existing immutable node mapping before invoking distribution. Keep configuration and manifest identity as separately verified fields for runtime observation. Preserve the existing default loader semantics.

**Discriminating fixture:** same reference, equal configuration digest, different target digest. Assert refusal and zero import, tag-replacement or deployment operations.

**WR-E1-IR-H03**

High

**Host-side registered namespace admission lacks an implementation route**

Affects WR-E1-05 · EXECUTION §3 · T03 · SOURCE-MAP · PROOF

The selected contract requires verification of the exact registered Temporal namespace before optional Worker creation and activation.

The current source route is:

reconcileOwnedDevSlot

ensureDevTemporalTenant

describeTemporalNamespace

parseTemporalDescribe

Namespace state is not returned

Verified sources: [tenant adapter](https://github.com/DenisSkulovic/offscreen-rpg/blob/2ffe95eb03f166eb3c5502bab7d501f169f25cab/tools/dev-environments/src/adapters/dev-temporal-tenant.mjs?utm_source=chatgpt.com), [namespace parser](https://github.com/DenisSkulovic/offscreen-rpg/blob/2ffe95eb03f166eb3c5502bab7d501f169f25cab/infra/platform/temporal/namespaces.mjs?utm_source=chatgpt.com#L23-L64), [startup composition](https://github.com/DenisSkulovic/offscreen-rpg/blob/2ffe95eb03f166eb3c5502bab7d501f169f25cab/tools/dev-environments/src/application/dev-slot-startup.mjs?utm_source=chatgpt.com#L500-L533).

`ensureDevTemporalTenant()` returns the namespace name and ID. The ordinary parser checks name, ID and retention, but does not enforce the registered-state predicate.

The shared source map recognizes this distinction. Nevertheless, T03 requires registered-state verification without assigning a concrete source seam that supplies it. Generic tenant provisioning changes are explicitly excluded.

**Material consequence:** the implementation agent must either weaken the pre-activation predicate to ordinary tenant readiness or invent an additional platform observation route. The application's subsequent independent verification does not satisfy the earlier deployment admission requirement.

**Required correction:** assign one narrow, read-only strict namespace observation route using the existing owned admin endpoint. Specify its exact name, ID and registered-state predicate, allowed source ownership and failure classification. Preserve ordinary tenant ensure semantics.

**Discriminating fixture:** matching name, ID and retention, but nonregistered or missing namespace state. Refuse optional creation and Tilt activation.

**WR-E1-IR-H04**

High

**Qualification burst lacks a settled durable acknowledgment and lock-custody protocol**

Affects WR-E1-05 T06/EXECUTION §5 and WR-E1-06 T01/PROOF

The packet correctly requires all five mission identities to be persisted before execution, acknowledged Run IDs to be persisted before result consumption, and the burst to use one admitted in-pod client process and connection.

The missing piece is the actual protocol that enforces those guarantees across the host-to-Pod subprocess boundary.

The normal client contract returns one JSON classification. The proof driver needs an incremental acknowledgment protocol, not simply a larger buffered response.

Additionally, the existing [withSlotOperationLock](https://github.com/DenisSkulovic/offscreen-rpg/blob/2ffe95eb03f166eb3c5502bab7d501f169f25cab/tools/dev-environments/src/domain/dev-worktree-registry.mjs?utm_source=chatgpt.com#L237-L244) is synchronous: it releases its handle in `finally` when the callback returns. Returning an unresolved Promise would release that lock before asynchronous proof execution finishes.

**Required ordering:**

1

Acquire exact slot-operation lock

2

Persist all five mission intents

3

Submit through one admitted Pod client

4

Receive each exact Run ID

5

Durably acknowledge on the host

6

Permit result consumption

7

Finalize evidence and release lock

**Material consequence:** a buffered implementation can consume outcomes before the owner persists the corresponding Run identities. An asynchronous implementation using the synchronous lock wrapper can permit park or reconfiguration during outstanding submissions.

**Required correction:** freeze a bounded acknowledgment protocol between the owner-side proof driver and the single in-pod client. A framed acknowledgment/confirmation exchange is sufficient. Hold the existing explicit lock handle through subprocess settlement and final identity verification, rather than returning a Promise through the synchronous wrapper.

Specify refusal and uncertainty semantics when persistence, transport or confirmation fails. Preserve the original five UUIDs; no fresh submission or automatic retry.

**Discriminating fixtures:** fail host persistence after one acknowledged start; interrupt transport before the remaining acknowledgments; attempt park while the burst is pending. Verify acknowledgment-before-consumption and exclusive custody, not merely successful aggregate output.

## **5. Unaffected packet conclusions**

### **WR-E1-01 | Native host observation**

READY (dependency-gated)

The actual Durable Execution [host implementation](https://github.com/DenisSkulovic/offscreen-rpg/blob/c991cc74a7805f9ada418cdef1bb2da586ef0be7/packages/platform/temporal-runtime/src/host.ts?utm_source=chatgpt.com) supports the selected narrow observation seam.

The packet preserves:

- Native connection and Worker ownership.
- Starting, running, stopping, closing and failed state admission.
- Sticky termination failure and unsafe-release protection.
- Exactly one generation owner.
- Copied observational status without exposing native handles.

The existing host fixtures cover overlapping lifecycle operations, partial acquisition, unexpected termination, failure precedence and unsafe release. Extending those fixtures with status observation is appropriately bounded.

**First dispatch:** T01 after accepted DE integration and verification of the actual host postcondition. T02 follows serially.

No additional native test belongs to this Change.

### **WR-E1-02 | Synthetic workload and bundle**

Apart from H01, the workload contract is sufficiently determined.

Actual Agent Core source supports the exact seven-field MissionV1, Workflow identity derivation, static definition admission, empty capability registry and existing execution loop. The [generateMission implementation](https://github.com/DenisSkulovic/offscreen-rpg/blob/2ffe95eb03f166eb3c5502bab7d501f169f25cab/packages/ai/agent-core/src/loop/generate.ts?utm_source=chatgpt.com) already owns the selected native Activity timeout, cancellation and retry policy.

The installed-plugin refusal fixtures, immutable prebuild, actual bundle hashing and exact registration checks are correctly assigned.

No additional synthetic framework or modification of Agent Core is necessary.

### **WR-E1-03 | Process lifecycle and exact-run client**

READY (dependency-gated)

This is a particularly important packet, and its lifecycle decisions are sufficiently closed.

| Scenario                               | Selected behavior                               |
| -------------------------------------- | ----------------------------------------------- |
| Shutdown during connection acquisition | Latch intent; settle acquisition and close once |
| Shutdown during Worker creation        | Await admitted handoff; never become ready      |
| Unexpected native termination          | Sticky process failure                          |
| Cleanup failure                        | Nonzero exit; preserve primary failure          |
| Duplicate start                        | Reconcile original UUID                         |
| Observation timeout                    | Uncertainty, not execution failure              |
| Exact-Run lookup                       | Explicit Run ID, queue and profile verification |
| Payload mismatch                       | Refusal                                         |
| Invalid bundle                         | Refusal before native acquisition               |

The native host's actual refusal to close during `starting` or `stopping` is respected. The application does not attempt to release the native connection independently.

The contract also correctly distinguishes optimistic local `POLLING` status from demonstrated remote task dispatch.

The 90-second startup deadline, 35-second total shutdown deadline and 45-second Pod grace are preserved.

**First dispatch:** T01 after WR-E1-01 and corrected WR-E1-02 join, with accepted DE synchronized. The H01 correction does not require a redesign of 03.

### **WR-E1-04 | Artifact and render**

Except for H02, the selected construction route is acceptable.

I verified the existing Dockerfile, image fingerprinting, loader, Helm schema, rendering helpers and graph assertions. The dormant optional-role binding can be introduced without changing the public activation path.

The four existing image roles, six default Deployments and three Services remain protected by the specified baseline comparisons.

The decision to defer the actual image build until WR-E1-06 is correct. It avoids compiling an intentionally incomplete application during parallel construction.

### **WR-E1-05 | Owned activation**

The main ownership algorithm is well specified, subject to H03 and H04.

Simplified custody model. UID acknowledgment is an ordering boundary, not an additional persisted phase.

The packet's strongest decision is retaining optional ownership independently of the active session. It avoids treating parked resources as unowned merely because the Tilt process no longer exists.

The registry's actual v2 structure supports a separate optional record. The proposed selected-record compare-and-write under the registry lock preserves sibling-slot updates.

The existing six-role assumptions are correctly identified in startup, graph validation, status, launch assessment, rollback and park. The packet assigns their migration within one atomic Change rather than exposing a partially supported seventh role.

I do not require a registry version migration, a generalized deployment controller or automatic incompatible-artifact replacement.

### **WR-E1-06 | Joint qualification**

The qualification scope is appropriate, with H04 requiring correction before dispatch.

The selected matrix covers actual application execution, exact Run history, physical model invocation, duplicate refusal, malformed admission, replay, same-generation replacement, replica compatibility, shutdown, privacy and retained ownership.

The generic Durable Execution qualification is reused rather than repeated. The application proof does not masquerade as Observability E2 dashboard certification.

## **6. Resource qualification assessment**

The resource contract should remain unchanged.

### **Per-Pod memory envelope**

**Lean · selected**

512 MiB limit

256

435

**Fallback · conditional**

768 MiB limit

384

652

Request / p95 threshold

Allowed peak range

Safety margin

| Replica configuration | Total requests | Total limits |
| --------------------- | -------------- | ------------ |
| One lean              | 256 MiB        | 512 MiB      |
| Two lean              | 512 MiB        | 1,024 MiB    |
| One fallback          | 384 MiB        | 768 MiB      |
| Two fallback          | 768 MiB        | 1,536 MiB    |

These are configured budgets, not measured consumption.

The qualification correctly demands actual container cgroup high-water evidence instead of relying on `kubectl top`, JavaScript heap statistics or bundle size. It includes native allocations and the in-Pod proof client.

The 4 GiB host floor, pending activation reservations, actual WSL pressure, node schedulability and separate image-build measurements are retained.

**No automatic fallback. No premature resource certification.** An inability to fit two replicas into current workstation capacity is a native qualification limitation, not a reason to block construction planning or increase memory limits preemptively.

## **7. Task-level dispatch assessment**

All 23 task cards were reviewed. The packet sizes are proportionate to their respective ownership boundaries.

| Change | Tasks | Dispatch sequence                             | Assessment      |
| ------ | ----- | --------------------------------------------- | --------------- |
| 01     | 2     | Observation → fixtures                        | Pass            |
| 02     | 3     | Profile → plugin → bundle                     | Correct H01     |
| 03     | 4     | Admission → daemon → client → join            | Pass            |
| 04     | 4     | Build → distribution → chart → graph          | Correct H02     |
| 05     | 6     | Registry → CLI → startup → Tilt → park → exec | Correct H03/H04 |
| 06     | 4     | Driver → offline gate → native gate → closure | Correct H04     |

The proposed parallelism is legitimate:

- 01 and 02 have independent source ownership.
- 03 and 04 can proceed in parallel after 02 joins, once the required predecessors are satisfied.
- 05 must retain its atomic lifecycle and inventory migration.
- 06 owns the expensive joint qualification.

No task swarm, repeated architecture survey or broad native experiment is justified.

## **8. Review dimensions**

| Gate                          | Result                | Reason                                                                           |
| ----------------------------- | --------------------- | -------------------------------------------------------------------------------- |
| G0 · Repository and authority | PASS                  | Revisions, persisted defense, ratification and scope verified                    |
| G1 · Source truth             | FAIL — affected scope | Peer resolution, digest representation and namespace observation gaps            |
| G2 · Decisions closed         | FAIL — affected scope | H01–H04 require bounded contract corrections                                     |
| G3 · Task execution           | FAIL — affected scope | Affected cards cannot reliably deliver their specified postconditions as written |
| G4 · Parent dispatch          | PASS — ready scope    | 01/03 have determined first actions after dependencies                           |
| G5 · Concurrency              | FAIL — affected scope | Proof-execution lock lifetime needs explicit custody                             |
| G6 · Assigned proof           | FAIL — affected scope | H01–H04 require discriminating regression predicates                             |
| G7 · Economics and closure    | PASS                  | Appropriate construction/qualification separation and serialized joins           |

## **9. Nonblocking dispositions**

Preserve the existing architecture findings without reopening them.

| Finding      | Disposition                                                                                                          |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| WR-E1-AR-M01 | Preserved. Pending native startup may settle after shutdown intent; readiness remains false and cleanup is singular. |
| WR-E1-AR-M02 | Preserved. Uniform exact-Run identity and queue checks, with original payload comparison for reconciliation.         |
| WR-E1-AR-L01 | Resolved through canonical promotion. Selected, implemented and qualified claims remain distinct.                    |

One additional nonblocking recommendation:

**WR-E1-IR-M01:** explicitly identify final per-process log-stream completion after quiescence in the joint evidence receipt. The existing completeness oracle, late-event refusal and termination observation requirements provide sufficient authority; this would make the evidence finalization easier to audit. Retain under WR-E1-06 PROOF during construction, without requiring another pre-dispatch correction.

## **10. Dependency reconciliation**

The current integration branch comparisons establish that neither Durable Execution nor Observability E2 is already incorporated into the reviewed main revision.

Durable Execution provides the actual native host implementation and maintained qualification source. Observability E2 introduces relevant infrastructure and SQL-adapter changes that require ordinary affected-path reconciliation.

Neither is an architectural blocker.

| Dependency                                | Required boundary                                      |
| ----------------------------------------- | ------------------------------------------------------ |
| Accepted DE integration                   | Before dependent host/application dispatch             |
| Actual Agent Core pin reconciliation      | Before 02 construction                                 |
| Applicable E2 source reconciliation       | Before affected deployment and qualification execution |
| Accepted generic DE native evidence       | Before application native joint qualification          |
| Explicit operator permission and capacity | Before any live operation                              |

## **11. Required corrective pass**

**Correction checklist**

0 of 4 addressed

**H01** · Freeze application plugin peer pins and verify actual resolved dependency identity.

**H02** · Require exact immutable target equality before existing node-tag reuse.

**H03** · Assign the strict registered-namespace observation source route.

**H04** · Freeze incremental Run acknowledgment and lock-through-settlement custody.

Checklist for the planner. Checking an item does not establish an independent re-review verdict.

After these corrections, perform one targeted impact-based re-review of H01–H04. Reuse the READY conclusions for 01 and 03, provided their contracts remain unchanged.

Do not commission another comprehensive architectural or implementation-readiness review.

## **12. Final committee verdict**

Worker Runtime E1 · Readiness review 01

# **PARTIALLY READY**

Architecture

DEFENDED — preserved

Critical findings

0



High findings

4

Ready, dependency-gated

01, 03



Planner-blocked

02, 04, 05, 06



Additional design experiments

Not required



Native application proof

NOT RUN



Reviewed candidate

2ffe95eb03f166eb3c5502bab7d501f169f25cab

**Recommendation:** correct the four findings in one coordinated packet revision. Release independently eligible work when its own integration and commission prerequisites hold. The architecture is finished; the corrections concern implementation precision and evidence custody.

### **Review custody and limitations**

All six Change packets, the shared source map, group register, persisted architecture verdict, affected canonical contracts and relevant source anchors were inspected through read-only GitHub access. The review used repository revisions rather than remembered source. Local uncommitted files, installed SDK execution, actual cluster state and memory feasibility were not independently observed. No build, test, native experiment, deployment, provider call or repository mutation was performed.

The correction mechanisms above are reviewer-proposed resolutions to the identified gaps, not already ratified amendments.

Suggested persistence destination:

`work/changes/open/worker-runtime/READINESS-REVIEW-01.md`

Verdict delivered. Repository persistence remains with the authorized custodian.
