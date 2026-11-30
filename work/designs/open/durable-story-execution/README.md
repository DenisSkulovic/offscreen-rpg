# FPC-D06 | Durable Story Execution

**Standing:** OPEN, owner-selected for active investigation 2026-11-30; proposed E1 boundary, not defended, ratified, implementation-ready or commissioned. **Owner:** repository owner; design/planning: owner-assigned ChatGPT (read-only). **Integration:** main. **Activation baseline:** [`9eb719e7f873c15cf6e44bb7de65d0269458fbb8`](https://github.com/DenisSkulovic/offscreen-rpg/commit/9eb719e7f873c15cf6e44bb7de65d0269458fbb8). **Origin:** [launch stub](https://github.com/DenisSkulovic/offscreen-rpg/blob/06fa5655c05ff1639fea0c4a521226f014e451c0/work/designs/backlog/durable-story-execution/README.md), First Playable Campaign kickoff `59c1e2cb88f7e85c714250a37c3ea8239c496c78`. [Programme map](../../../undertakings/open/first-playable-campaign/UNDERTAKING.md#candidate-design-horizon).

**Parallel context:** D09 is now [open](../api-operation-admission-delivery/README.md); its polling-first transport proposal does not settle D06 execution status or admission semantics. Initial source inspection at `06fa5655c05ff1639fea0c4a521226f014e451c0`; activation refresh at `9eb719e7f873c15cf6e44bb7de65d0269458fbb8`.

## Direction and proposed E1

Turn the existing durable execution infrastructure into a consumer of real admitted narrative campaign operations: opening and admitted-choice continuation. One admitted operation has at most one authoritative logical publication; physical attempts may repeat only under the applicable custody and effect rules. Recovery is independent of the originating HTTP connection. A workflow completion is not itself a scene commit or financial settlement.

**Provisional posture:** evolutionary, additive and isolated. Reuse Temporal Runtime, Agent Core and Worker lifecycle, exact-run and bundle custody where suitable. Preserve existing workloads, queues, histories, legacy routes and proven mechanisms. Investigate physical composition before selecting package placement, queue/profile evolution or an additional process; no default new service or orchestration engine.

**Candidate E1:** a durable operation spine with admitted intent, recoverable dispatch, exact mission and execution identity, trusted activity composition, result/observation custody and publication eligibility. Start with a provider-free, contract-faithful deterministic opening/continuation fixture; prove an independently coherent component if actual counterpart contracts are not yet available. Real domain adoption requires the applicable shared contracts and joint proof. The boundary between E1 and subsequent real typed Storyteller composition remains an investigation decision, not an accepted split.

| In scope for investigation | Not a D06 responsibility |
| --- | --- |
| Durable admission-to-workflow handoff, reconciliation, cancellation, recovery and replay | Duplicate operation admission database, second scheduler or generic workflow framework |
| Exact execution, invocation, terminal delivery and observation custody | Game truth, creative policy, document adoption or financial authority |
| Trusted execution bindings and publication coordination | Reimplementing Agent Core, Library tools, model routing or provider retry policy |
| Supported native workload, artifact identity and correlated proof | Public deployment, legacy cutover, arbitrary workflows, general multi-agent orchestration, production-scale tuning |

## Current route

- [DIRECTION](DIRECTION.md): initial responsibility map, source observations, alternatives and seams to investigate.
- [INVESTIGATION](INVESTIGATION.md): execution landscape, outbox/native handoff, physical composition candidates and identity/authority offers.
- [CUSTODY](CUSTODY.md): identity conservation, exact handoff, private custody and eligibility proposals; [fault model](specimens/custody-model.py) (design-only).
- [EMBODIMENT](EMBODIMENT.md): preferred physical profile, package/SQL boundaries and recovery composition.
- [SEAMS](SEAMS.md): refreshed actual neighboring contracts, concrete offers and convergence checkpoints.
- [RECOVERY](RECOVERY.md): bounded same-identity native start, permanent Run fencing, recovery and E1 scope; [updated fault model](specimens/recovery-model.py).
- Canonical starting points: [execution and delivery](../../../../docs/technical/platform/execution-and-delivery.md), [Agent Core](../../../../docs/technical/platform/agent-core.md), [Agent Worker](../../../../docs/technical/platform/agent-worker.md), [generation and publication](../../../../docs/technical/storyteller/generation-and-publication.md).

**Current checkpoint:** recovery and native protocol at `3dc02f16bc969c6762dfe977df8300607c71f9ff`, refreshed `c640a74a74a2d5879a713ae02db263fa95eac732` (D09 convergence reviewed). Candidate bounded three same-identity start reservations while unbound, permanent exact Run binding, durable parked handoff, same-Run replay and exact-envelope publication-only recovery. Pinned Temporal SDK 1.24.0 source inspected; 19/19 abstract specimen PASS, actual SQL/native/host proof NOT RUN. Prior one-shot policy superseded. No counterpart approval or proof upgrade.

**Next decision:** freeze isolated provider-free E1 component ABI, exact capture/port/schema/transaction fencing and proof matrix, verify actual deployment/build/import closure. Converge D04/D02 private result-ready and publication-only recovery predicate before actual domain integration; real typed agent and funded binding remain gated.

**Next review trigger:** after precise component contract/schema and proof design, verify actual source and deployment constraints, then author defense and independent architecture review. Refresh affected counterpart revisions; no formal committee yet.

**Freeze/acceptance intent:** exact ownership and identifiers; no lost admitted handoff or duplicate logical publication; no stale, mismatched or unauthorized result accepted; no blind paid resend; truthful uncertainty; explicit recovery and cancellation semantics; selected supported host and immutable artifact identity; discriminating component and joint proofs with named owners. Native qualification and funded demonstration retain their existing separate prerequisites and permissions. No new runtime or test result is claimed here.
