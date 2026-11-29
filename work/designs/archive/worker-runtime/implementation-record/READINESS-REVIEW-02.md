# **Worker Runtime E1 | Readiness review 02**

READY · Dependency-gated

Targeted independent re-review · Read-only

**All four blocking findings are closed.** The corrected packets establish sufficiently precise implementation contracts, source ownership, failure semantics and discriminating proof obligations. No further architecture review or planning correction is required.

Changes ready

# **6/6**

High findings closed

# **4/4**

Remaining blockers

# **0**

New findings

# **0**

## **1. Verified review baseline**

| Reference                  | Verified revision                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Repository                 | [DenisSkulovic/offscreen-rpg](https://github.com/DenisSkulovic/offscreen-rpg?utm_source=chatgpt.com)                                  |
| Branch                     | `main`                                                                                                                                |
| Previous review candidate  | [2ffe95eb03f1](https://github.com/DenisSkulovic/offscreen-rpg/commit/2ffe95eb03f166eb3c5502bab7d501f169f25cab?utm_source=chatgpt.com) |
| Current reviewed candidate | [98f3c841388e](https://github.com/DenisSkulovic/offscreen-rpg/commit/98f3c841388e7211df179980d1b7fb16a10147c7?utm_source=chatgpt.com) |
| Accepted architecture      | `b594e5f9028f`                                                                                                                        |
| Revision drift             | 2 commits ahead, 0 behind                                                                                                             |

**Exact reviewed SHA:**

`98f3c841388e7211df179980d1b7fb16a10147c7`

Current main HEAD was verified again after the review and remained unchanged.

Inspected the current `AGENTS.md`, `CHATGPT.md`, applicable workflow, planner investigation, packet design, artifact quality and [independent readiness review standard](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/.agents/references/packet-readiness-review.md?utm_source=chatgpt.com).

Read the persisted [READINESS-REVIEW-01.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/work/changes/open/worker-runtime/READINESS-REVIEW-01.md?utm_source=chatgpt.com) and verified the [revision comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/2ffe95eb03f166eb3c5502bab7d501f169f25cab...98f3c841388e7211df179980d1b7fb16a10147c7?utm_source=chatgpt.com).

No affected runtime source changed between these candidates. WR-E1-01 and WR-E1-03 changed only their readiness declarations. Their previous verdicts remain valid.

## **2. Individual readiness verdicts**

**WR-E1-01** · Native host observation

Previous READY verdict retained

READY

**WR-E1-02** · Synthetic workload and immutable bundle

H01 independently closed

READY

**WR-E1-03** · Process lifecycle and exact-Run client

Previous READY verdict retained

READY

**WR-E1-04** · Immutable artifact and rendering

H02 independently closed

READY

**WR-E1-05** · Owned activation, status and parking

H03, H04 independently closed

READY

**WR-E1-06** · Maintained joint qualification

H04 independently closed

READY

All six verdicts are dependency-gated. None constitutes implementation commission or live-operation permission.

## **3. Targeted finding dispositions**

### **WR-E1-IR-H01 | Exact plugin composition**

CLOSED

WR-E1-02 · T01, T03, PROOF · downstream 06

The corrected application manifest now assigns every previously missing peer pin. I independently compared these assignments with the actual [Agent Core manifest](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/packages/ai/agent-core/package.json?utm_source=chatgpt.com) and [pnpm lockfile](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/pnpm-lock.yaml?utm_source=chatgpt.com).

| Dependency                        | Selected exact pin | Assignment |
| --------------------------------- | ------------------ | ---------- |
| Temporal Workflow/Worker/Activity | 1.24.0             |            |
| Vercel Temporal plugin            | 2.0.0              |            |
| AI SDK provider                   | 4.0.39             |            |
| AI SDK                            | 7.0.183            |            |
| AI SDK MCP                        | 2.0.66             |            |
| long                              | 5.3.2              |            |
| protobufjs                        | 8.7.1              |            |
| zod                               | 4.6.7              |            |

The full resolved plugin snapshot recorded in the corrected SOURCE-MAP matches the current Core importer, including its transitive peer suffixes.

More importantly, the correction does not mistake manifest equality for actual dependency identity.

Four independent identity boundaries. Failure at any boundary prevents a usable bundle receipt.

The corrected proof requires anchored resolution from both compiled consumers, actual plugin `/workflow` resolution, real package roots, composition of the Webpack instrumentation with the existing plugin hook, and examination of nested or concatenated modules.

Unused peers need not appear in the bundle. Dependencies reachable from only one consumer are checked against that consumer's actual resolution rather than through invented imports.

The same-version/different-snapshot, different-installed-root and substituted-bundle-resource fixtures discriminate the original failure.

The joined offline gate in 06 repeats these checks after 03 modifies the application importer.

**Verdict:** H01 closed. No dependency upgrades, new MCP capability or Agent Core architectural change is required.

Evidence: [02 TASKS](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/work/changes/open/worker-runtime/2026-11-29--wr-e1-02-workload-bundle/TASKS.md?utm_source=chatgpt.com) · [02 PROOF](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/work/changes/open/worker-runtime/2026-11-29--wr-e1-02-workload-bundle/PROOF.md?utm_source=chatgpt.com).

### **WR-E1-IR-H02 | Immutable image identity**

CLOSED

WR-E1-04 · T02, PROOF · downstream 05/06

Verified the actual [`ensureKindImage`, `readKindImageIdentity` and `parseCtrDigest`](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/infra/images/distribution/kind-image-loader.mjs?utm_source=chatgpt.com) implementation.

The existing loader obtains the host identity through Docker `.Id` and determines whether a node requires loading through `targetDigest` inequality. Configuration identity alone is not sufficient.

The correction now uses exactly that representation.

### **Discriminating collision scenario**

Illustrative digest identities, not measured image values

Admitted host image

**digest = A**

**Kind node 1**

Mapping absent

Normally importable

**Kind node 2**

configId = A

targetDigest = B

Refuse entire distribution

0 exports · 0 imports · 0 tag replacements · 0 deployments

The corrected packet also requires strict inventory interpretation, which is material because the existing generic parser can treat certain incomplete matching rows as absent.

| Condition                     | Selected agent-only behavior            |
| ----------------------------- | --------------------------------------- |
| Exact existing target         | Reuse                                   |
| Verified absent mapping       | Import permitted                        |
| Same config, different target | Refuse                                  |
| Malformed or duplicate row    | Refuse                                  |
| Unreadable inventory          | Refuse                                  |
| Missing expected node         | Refuse                                  |
| Mapping changes before import | Recheck and refuse conflicting mutation |
| Final target mismatch         | No successful receipt                   |

The all-node admission gate resides inside the existing image authority, before export or import. Immediate pre-import checks and final verification are assigned. Existing dev union and release semantics remain unchanged.

05 validates exact target equality for every node in its durable binding. Configuration and manifest digests remain separate observation fields. 06 repeats the affected checks at the joined offline gate.

**Verdict:** H02 closed. The correction resolves the actual replacement hazard without changing the generic loader's established semantics.

Evidence: [04 TASKS](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/work/changes/open/worker-runtime/2026-11-29--wr-e1-04-artifact-render/TASKS.md?utm_source=chatgpt.com) · [04 PROOF](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/work/changes/open/worker-runtime/2026-11-29--wr-e1-04-artifact-render/PROOF.md?utm_source=chatgpt.com).

### **WR-E1-IR-H03 | Registered namespace admission**

CLOSED

WR-E1-05 · T03, T04, EXECUTION §3, PROOF

The correction assigns a concrete additive observer:

`observeRegisteredDevNamespace(name, expectedId, {run})`

Its assigned owner is the existing `infra/platform/temporal/namespaces.mjs`.

I verified the actual [namespace command and parser](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/infra/platform/temporal/namespaces.mjs?utm_source=chatgpt.com), [tenant adapter](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/tools/dev-environments/src/adapters/dev-temporal-tenant.mjs?utm_source=chatgpt.com) and [startup composition](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/tools/dev-environments/src/application/dev-slot-startup.mjs?utm_source=chatgpt.com).

### **Selected admission sequence**

**Ordinary tenant ensure**

Existing behavior preserved

**Strict registered-state observation**

Exact name, ID, 86400s retention and explicit state

**Capacity admission and artifact preparation**

**Refresh exact namespace observation**

**Optional creation at zero replicas**

Persist intent, observe and acknowledge UID

**Final strict observation**

**Active Tilt handoff**

Failed strict observation prevents the subsequent optional mutation or activation handoff.

The observer uses the existing owned admin route, with an explicit read-only `describe` operation and the existing 30-second command bound.

It requires an exact namespace name and UUID, correct retention, and an explicitly recognized registered state. Missing state, conflicting aliases, wrong identity, malformed output and transport failure all refuse. It cannot create, retry registration or repair a namespace.

Ordinary tenant provisioning and its parser remain unchanged. Never-opted-in default slots do not acquire this additional requirement.

The focused fixtures cover failure at each relevant activation boundary, including the original case of correct name, ID and retention but missing or nonregistered state.

**Verdict:** H03 closed. The implementation route, ownership, return contract and ordering are sufficiently determined.

The actual installed CLI serialization remains a construction/native verification matter; the packet does not claim it has already been observed.

Evidence: [05 EXECUTION](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/work/changes/open/worker-runtime/2026-11-29--wr-e1-05-owned-activation/EXECUTION.md?utm_source=chatgpt.com) · [05 TASKS](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/work/changes/open/worker-runtime/2026-11-29--wr-e1-05-owned-activation/TASKS.md?utm_source=chatgpt.com).

### **WR-E1-IR-H04 | Asynchronous lock and durable Run custody**

CLOSED

WR-E1-05 T06 · WR-E1-06 T01 · shared execution contract

This was the most consequential correction. The new contract resolves both the asynchronous lock-lifetime defect and the missing cross-process acknowledgment protocol.

Verified the actual [`acquireSlotOperationLock` and `withSlotOperationLock`](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/tools/dev-environments/src/domain/dev-worktree-registry.mjs?utm_source=chatgpt.com#L185-L244) implementations and the session wrapper.

The existing explicit handle is compatible with asynchronous custody. The synchronous wrapper is not. The corrected packet makes that distinction unambiguous.

### **Lock and acknowledgment lifetime**

Server execution may overlap before confirmation. Client history/result consumption is prohibited until all five confirmations have been received.

#### **Protocol precision**

| Property                     | Frozen contract              |
| ---------------------------- | ---------------------------- |
| Client processes/connections | Exactly one                  |
| Mission identities           | Five original UUIDs          |
| Transport                    | Piped newline-delimited JSON |
| Maximum frame                | 128 KiB                      |
| Frame count                  | ≤16 per direction            |
| Native start RPC             | 5 seconds                    |
| Confirmation deadline        | ≤5 seconds each              |
| Result observation           | 30 seconds total             |
| Child deadline               | 80 seconds                   |
| Parent invocation            | 90 seconds                   |
| Local termination/settlement | Additional bounded 5 seconds |

The valid exchange requires six parent frames and eleven child frames, fitting within the declared bounds.

Exact protocol version, qualification-run identity, mission identity, sequence and Temporal Run identity are assigned. The confirmation is emitted only after successful durable append and sync.

The parent owns child settlement, final observation and final journal persistence under the explicit slot handle. An error event is not mistaken for subprocess close. Transport loss is not mistaken for remote execution termination.

#### **Failure and concurrency discrimination**

| Injected failure                    | Required consequence                     |
| ----------------------------------- | ---------------------------------------- |
| Initial intent persistence fails    | Zero executions                          |
| Acknowledgment sync fails           | No confirmation of that ack              |
| Confirmation lost                   | Retain durable known prefix; uncertainty |
| Transport interrupted               | Preserve original identities; no retry   |
| Premature outcome frame             | Refuse                                   |
| Wrong or duplicate Run identity     | Refuse                                   |
| Park during pending confirmation    | Slot operation refuses                   |
| Park during subprocess settlement   | Slot operation refuses                   |
| Unrelated slot operation            | Remains independent                      |
| Final observation/persistence fails | No successful receipt                    |

The 05/06 ownership split is coherent. Change 05 supplies the fixed, bounded asynchronous execution seam. Change 06 owns the framed exchange and qualification journal. Normal public commands retain their single JSON classification.

The correction appropriately preserves the cooperative local custody model. It does not claim that `kubectl exec` is an atomic remote Pod-UID fence.

**Verdict:** H04 closed for both 05 and 06. No additional protocol design or native experiment is required before implementation.

Evidence: [05 EXECUTION §7](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/work/changes/open/worker-runtime/2026-11-29--wr-e1-05-owned-activation/EXECUTION.md?utm_source=chatgpt.com#7-asynchronous-proof-exec-custody) · [06 PROOF](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/work/changes/open/worker-runtime/2026-11-29--wr-e1-06-joint-qualification/PROOF.md?utm_source=chatgpt.com#burst-acknowledgment-and-lock-custody).

## **4. Affected readiness gates**

| Gate                          | Review 01     | Review 02        |
| ----------------------------- | ------------- | ---------------- |
| G0 · Repository and authority | Pass          | PASS             |
| G1 · Source truth             | Fail          | PASS             |
| G2 · Decisions closed         | Fail          | PASS             |
| G3 · Task execution           | Fail          | PASS             |
| G4 · Parent dispatch          | Pass, partial | PASS             |
| G5 · Concurrency              | Fail          | PASS             |
| G6 · Assigned proof           | Fail          | PASS             |
| G7 · Economics and closure    | Pass          | PASS · inherited |

These are **planning-readiness gates**, not executed implementation tests.

The previously failed dimensions were reassessed only within the correction impact. Unaffected evidence and task simulations are inherited from review 01.

The six-task atomic ownership boundary in 05 remains justified. The corrections introduce no additional Change, false parallelism or redundant heavy acceptance campaign.

## **5. Implementation release disposition**

### **Verified dependency graph**

Independent construction lanes remain parallel where their actual source prerequisites permit.

| Change | First eligible dispatch                                               |
| ------ | --------------------------------------------------------------------- |
| 01     | T01 after accepted DE integration and host postcondition verification |
| 02     | T01 after current Agent Core pin reconciliation                       |
| 03     | T01 after 01/02 join and DE synchronization                           |
| 04     | T01 after 02 joins; parallel with 03                                  |
| 05     | T01 after 03/04 join and affected source reconciliation               |
| 06     | T01 after 01–05 join and assigned integration prerequisites           |

02 can begin construction independently of DE integration, subject to commission and verified source. There is no reason to hold it behind unrelated predecessor work.

The [group register](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/work/changes/open/worker-runtime/README.md?utm_source=chatgpt.com) and [SOURCE-MAP](https://github.com/DenisSkulovic/offscreen-rpg/blob/98f3c841388e7211df179980d1b7fb16a10147c7/work/changes/open/worker-runtime/SOURCE-MAP.md?utm_source=chatgpt.com) preserve the correct dependency structure and correction ownership.

## **6. Preserved nonblocking findings**

| Finding      | Final disposition                                                                                                                               |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| WR-E1-AR-M01 | Preserved. Pending startup settlement after shutdown intent; no readiness and singular cleanup.                                                 |
| WR-E1-AR-M02 | Preserved. Uniform exact-Run and queue verification, including original payload equality for reconciliation.                                    |
| WR-E1-AR-L01 | Resolved through canonical promotion. Selected, implemented and qualified claims remain distinct.                                               |
| WR-E1-IR-M01 | Deferred, nonblocking. Explicit final per-process log-stream completion after quiescence; retained destination in 06 PROOF during construction. |

None requires another correction cycle or prevents commission.

The selected lean resource profile, conditional fallback, native memory predicates and provider-free qualification boundaries remain unchanged.

## **7. Final committee verdict**

Worker Runtime E1 · Readiness review 02

# **READY FOR COMMISSION**

Architecture

**DEFENDED · preserved**

Ready Changes

6 of 6

Unresolved Critical / High

**0 / 0**

Additional planning corrections

None

Native application proof

NOT RUN

Implementation commission

Not granted by this review

Reviewed candidate SHA

98f3c841388e7211df179980d1b7fb16a10147c7

Copy reviewed SHA

**Release recommendation:** persist this verdict, promote WR-E1-02, 04, 05 and 06 to READY (dependency-gated), retain the existing 01/03 verdicts, and proceed with owner commission under the established branch and integration policy.

No third readiness review is warranted on the inspected candidate.

### **Review custody and limitations**

This review was deliberately impact-based. Current repository source anchors, corrected packet contents, affected downstream contracts, shared source map and group register were inspected. Unaffected architecture and readiness evidence was reused as requested.

Installed application dependency resolution, generated bundle resources, native namespace serialization, actual Kind distribution, runtime protocol behavior and memory consumption have not been executed or observed. They remain assigned implementation and qualification obligations, not passed evidence.

No implementation, build, test, native experiment, provider call, branch creation or repository mutation was performed. No execution-client choice or new architectural decision was introduced.

Suggested persistence destination:

`work/changes/open/worker-runtime/READINESS-REVIEW-02.md`

**Verdict delivered. Repository persistence remains with the authorized custodian.**
