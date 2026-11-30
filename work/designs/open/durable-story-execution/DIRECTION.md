# D06 | Initial direction and investigation map

**Standing:** author hypothesis at activation baseline [`06fa5655c05ff1639fea0c4a521226f014e451c0`](https://github.com/DenisSkulovic/offscreen-rpg/commit/06fa5655c05ff1639fea0c4a521226f014e451c0); not a frozen contract. [Design entry](README.md).

## 1. Intended composition

```mermaid
flowchart TD
  Edge["D08 / D09: authenticated operation delivery"] --> Admit["D04: authoritative admission + durable intent"]
  Admit --> Relay["D06: recoverable dispatch"]
  Relay --> Workflow["D06: durable story workflow"]
  Workflow --> Writer["D05: mission preparation / interpretation"]
  Workflow --> Core["Agent Core + Worker: trusted execution"]
  Writer --> Core
  Core --> Library["D02: Library / Workbench"]
  Core --> Inference["D03: guarded inference"]
  Core --> Custody["D06: exact result / observations / eligibility"]
  Custody --> Publish["D04 + D02: atomic publication"]
  Publish --> Edge
```

This is a responsibility and causal map, not an approved service topology or execution order for every phase. PostgreSQL domain state is the publication truth; Temporal history is execution truth; D03 records provider effect and financial truth. Preserve separate authorities even where records share infrastructure. D06 coordinates them; it does not become an alternative source of domain or billing truth.

## 2. Observations from current source and receipts

| Anchor | Observation / implication |
| --- | --- |
| [Synthetic Workflow](../../../../apps/agent-worker/src/workloads/storyteller/workflow.ts) `storytellerDeveloperMissionV1` | Parses mission, checks Workflow ID, invokes `executeMission` with fixed definition/model and refusing tool dispatch. Not a real campaign consumer. |
| [Worker daemon](../../../../apps/agent-worker/src/runtime/daemon.ts) `createDaemon`, `workerOptions` | Owns process lifecycle, admission/bundle checks, synthetic plugin and fixed Worker options. Reuse host lifecycle; investigate how actual trusted Activities and artifact configuration should be composed. |
| [Exact-run client](../../../../apps/agent-worker/src/client/execution.ts) | Explicit Run identity, exact start verification, bounded RPC/observation and uncertainty classifications. Existing synthetic/operator path is not a durable domain outbox or campaign admission. |
| [Agent Core E1](../../../../docs/technical/platform/agent-core.md) and [native evidence](../../../../evidence/runs/2026-11-29-durable-execution-e1.md) | Bounded plain probe 5/5, Core 29/29 at the recorded candidate; not native campaign adoption. |
| [Worker Runtime evidence](../../../../evidence/runs/2026-11-29-worker-runtime-e1.md) | Source accepted, native matrix deferred after failure; exact applicable host/DER gates remain for actual native adoption. Offline design is not blocked by this. |
| [D05 promoted integration holds](../../../../packages/storyteller/NARRATIVE-INTEGRATION.md) | Current Core E1 is string/text with static capabilities; D03 planned typed extension is narrow fixture recipes. Real Storyteller recipe, tools and terminal semantics require explicit generic/runtime/inference evolution or a smaller supported composition. |

This is an initial source inspection, not a complete caller, dependency, persistence or test census. Local dirty paths and unpushed parallel work are unobserved. Refresh before decisions and construction.

## 3. Alternatives to discriminate

Consulted [durable operations](../../../../.agents/knowledge/durable-operations.md#4-synchronous-async-and-workflow-patterns) and its external ambiguity guidance. The real decision concerns cross-store delivery, custody and replay, not simply choosing an asynchronous technology.

| Option | Initial judgment / evidence needed |
| --- | --- |
| Start Temporal directly in the HTTP request | Insufficient alone for committed SQL intent and lost start acknowledgement. Keep exact-start primitives, not caller-dependent custody. |
| SQL transactional outbox to existing Temporal workflow | Preferred hypothesis: atomic durable intent plus recoverable, potentially duplicate dispatch. Decide relay ownership, dedupe, exact-start reconciliation, retention and crash cases from actual D04/host source. |
| SQL-only durable job state machine | Credible for simple jobs; would duplicate capabilities already provided by Temporal for multi-stage durable agent execution. Reconsider only if the selected workflow does not justify its complexity. |
| Separate generic workflow service / broker | No demonstrated need; would add authority and operational complexity. Reconsider only for evidenced isolation, capacity or ownership requirements. |
| Directly adopt legacy generation custody | Inspect proven narrow mechanisms and compatibility constraints; do not assume the exploratory state machine matches renewed domain/financial semantics. |

No new persistence schema, Workflow type, queue, public status enum, retry policy or package export is selected by this table.

## 4. Seam map and earliest necessary decisions

| Owner | Provisional interface expectation; not counterpart approval | Decision checkpoint |
| --- | --- | --- |
| D04 [campaign authority](../campaign-scene-authority/BOUNDARIES.md) | Authoritative operation and mission capture, domain-owned durable dispatch intent, current frontier checks, publication receipt and eligibility predicate. D06 must not create parallel admission truth. | Before affected identity, handoff and publication construction |
| D02 [Library / Workbench](../library-and-workbench/RECONCILIATION.md) | Trusted scoped invocation and preparation, exact selected evidence and artifact seal. D02 owns grants, stage and root semantics. | Before actual domain Activity binding or result adoption |
| D05 [Storyteller](../../../../packages/storyteller/NARRATIVE-INTEGRATION.md) | Bind immutable preparation, terminal delivery and actual observation history; preserve exact identity across replay. Candidate-body commitment precedes selection seal and terminal envelope. | Before actual terminal codec, delivery or integration freeze |
| D03 [inference](../../../../docs/technical/platform/inference.md) | Financial grant, dispatch/settlement/uncertainty and approved recipe remain authoritative; no D06 paid retry rule. | Before funded bindings/activation; real typed recipe compatibility earlier as applicable |
| D09 [operation delivery offer](../api-operation-admission-delivery/README.md) | Owner-scoped operation status projection, retry/reconciliation of same command, bounded reads; no HTTP lifetime dependency, no second operation DB. | Before shared status/receipt and actual edge integration freeze |
| Existing Core / Worker / Temporal | Generic execution contracts, capability registry limitations, trusted runtime acquisition and pinned artifact identity. | Before physical composition and native proof selection |

Parallel work is expected: [seam convergence](../../../../.agents/rules/target-driven-renewal.md#parallel-design-evolution-and-seam-convergence-owner-direction-2026-11-30) distinguishes compatible mechanical drift, successor capability gaps and material semantic conflicts. Inspect actual counterpart revisions at checkpoints, record precise offers, hold only affected unsafe work, and do not infer acceptance from another chat. An independently complete provider-free component may use isolated faithful fixtures; it must not expose an unqualified real integration path.

## 5. Investigation sequence

1. Trace current execution source: actual host, Core, Worker, synthetic client, legacy task/result and publication custody, relevant tests and data/transaction boundaries. Determine reusable mechanisms versus legacy-only behavior.
2. Define exact identity conservation and authoritative records: admission, mission, Workflow/Run, invocation, terminal delivery, result commitment, financial receipt and published scene. Compare dispatch/reconciliation/retention options and stale-result fencing.
3. Decide physical composition and capability evolution. Inspect actual Core/D03 constraints and whether generic extension belongs in separate ownership; avoid embedding a second agent loop in D06. Check version-matched SDK/source before material native protocol decisions.
4. Model cancellation, timeout, lost acknowledgement, duplicate relay/Activity, provider ambiguity, publication rollback and recovery. No browser disconnect as cancellation. Cancellation authority and exact terminal mappings remain unresolved.
5. Produce a discriminating executable specimen and evidence for the selected E1; separate component proof, native integration and funded gates. Challenge the design, establish exact candidate, defend independently, ratify and only then promote canon and prepare bounded Changes.

## 6. Proof intent and later horizon

The candidate proof must distinguish lost start acknowledgement from no start, duplicate delivery from a second logical operation, replay of the saved result from new inference, stale result from eligible publication, and committed publication from lost response. Use exact correlated identities and negative checks; no fake authorization or unapproved paid dispatch. Actual native host proof is separate from local fixture evidence, and M1 remains a real distributed browser fixture campaign under the programme. Funded M2/M3 require D03 and explicit spend permission.

Potential later evolutions: actual guarded Storyteller composition where not achieved in E1; operational sophistication (version rollout, recovery tooling, capacity pools, retention). Do not defer required current correctness or manufacture separate Designs if the work naturally belongs together. Scope split, exact ABI, persistence placement and native gate mapping remain open.
