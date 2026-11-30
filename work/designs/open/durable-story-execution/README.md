# FPC-D06 | Durable Story Execution

**Standing:** OPEN, owner-selected for active investigation 2026-11-30; proposed E1 boundary, not defended, ratified, implementation-ready or commissioned. **Owner:** repository owner; design/planning: owner-assigned ChatGPT (read-only). **Integration:** main. **Activation baseline:** [`9eb719e7f873c15cf6e44bb7de65d0269458fbb8`](https://github.com/DenisSkulovic/offscreen-rpg/commit/9eb719e7f873c15cf6e44bb7de65d0269458fbb8). **Origin:** [launch stub](https://github.com/DenisSkulovic/offscreen-rpg/blob/06fa5655c05ff1639fea0c4a521226f014e451c0/work/designs/backlog/durable-story-execution/README.md), First Playable Campaign kickoff `59c1e2cb88f7e85c714250a37c3ea8239c496c78`. [Programme map](../../../undertakings/open/first-playable-campaign/UNDERTAKING.md#candidate-design-horizon).

**Parallel context:** D09 is now [open](../api-operation-admission-delivery/README.md); its polling-first transport proposal does not settle D06 execution status or admission semantics. Initial source inspection at `06fa5655c05ff1639fea0c4a521226f014e451c0`; activation refresh at `9eb719e7f873c15cf6e44bb7de65d0269458fbb8`.

## Direction and proposed E1

Turn the existing durable execution infrastructure into a consumer of real admitted narrative campaign operations: opening and admitted-choice continuation. One admitted operation has at most one authoritative logical publication; physical attempts may repeat only under the applicable custody and effect rules. Recovery is independent of the originating HTTP connection. A workflow completion is not itself a scene commit or financial settlement.

**Provisional posture:** evolutionary, additive and isolated. Reuse Temporal Runtime, Agent Core and Worker lifecycle, exact-run and bundle custody where suitable. Preserve existing workloads, queues, histories, legacy routes and proven mechanisms. Investigate physical composition before selecting package placement, queue/profile evolution or an additional process; no default new service or orchestration engine.

**Preferred E1 for defense:** independent provider-free execution spine, real PostgreSQL and native Temporal, maintained transaction-backed opening/continuation fixture; actual D04/D02/D05 and typed Core composition intentionally excluded and gated as a successor. New private custody workspace, managed outbox, exact native binding and result custody. See COMPONENT/SCHEMA/PROOF; no real product profile, API or funded binding.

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
- [COMPONENT](COMPONENT.md): preferred E1 boundary, exact fixture tuples, mandatory authority port and native sequence.
- [SCHEMA](SCHEMA.md): three D06 table families, internal constraints, managed transactions and fixture authority isolation.
- [PROOF](PROOF.md): eight component acceptance gates, actual source/deployment anchors and four successor gates.
- Canonical starting points: [execution and delivery](../../../../docs/technical/platform/execution-and-delivery.md), [Agent Core](../../../../docs/technical/platform/agent-core.md), [Agent Worker](../../../../docs/technical/platform/agent-worker.md), [generation and publication](../../../../docs/technical/storyteller/generation-and-publication.md).

**Current checkpoint:** E1 component consolidation at `ec6b61fb18ba3dd20b1084e510d2ea9da1368e30`. Select isolated provider-free durable spine for defense, not actual Storyteller integration; explicit fixture profile/queue, bounded canonical tuples and authority port, three private custody tables, managed outbox and SQL policies, real native + SQL proof matrix. No native or implementation proof upgrade. Prior broad integration offers superseded for E1 only.

**Next decision:** focused author defense: settle exact supported fixture activation under Worker/DER (artifact/lease/DB role), challenge SQL and native protocol races, check pinned Drizzle/SDK and source closure feasibility; reconcile any material candidate flaw. Then freeze candidate and independent architecture committee. Actual D04/D02/D05/Core, edge and funded contracts remain joint successor gates, not a global E1 dependency.

**Next review trigger:** author defense with exact candidate and resolved indispensable profile/authority/protocol choices; refreshed affected counterpart revisions before independent committee. No canonical promotion, implementation packet or commission yet.

**Freeze/acceptance intent:** exact ownership and identifiers; no lost admitted handoff or duplicate logical publication; no stale, mismatched or unauthorized result accepted; no blind paid resend; truthful uncertainty; explicit recovery and cancellation semantics; selected supported host and immutable artifact identity; discriminating component and joint proofs with named owners. Native qualification and funded demonstration retain their existing separate prerequisites and permissions. No new runtime or test result is claimed here.
