# FPC-D06 | Durable Story Execution

**Standing:** OPEN, owner-selected for active investigation 2026-11-30; selected E1 independently DEFENDED and owner-ratified 2026-11-30; construction independently READY, explicit commission pending. **Owner:** repository owner; design/planning: owner-assigned ChatGPT (read-only). **Integration:** main. **Activation baseline:** [`9eb719e7f873c15cf6e44bb7de65d0269458fbb8`](https://github.com/DenisSkulovic/offscreen-rpg/commit/9eb719e7f873c15cf6e44bb7de65d0269458fbb8). **Origin:** [launch stub](https://github.com/DenisSkulovic/offscreen-rpg/blob/06fa5655c05ff1639fea0c4a521226f014e451c0/work/designs/backlog/durable-story-execution/README.md), First Playable Campaign kickoff `59c1e2cb88f7e85c714250a37c3ea8239c496c78`. [Programme map](../../../undertakings/open/first-playable-campaign/UNDERTAKING.md#candidate-design-horizon).

**Parallel context:** D09 is now [open](../api-operation-admission-delivery/README.md); its polling-first transport proposal does not settle D06 execution status or admission semantics. Initial source inspection at `06fa5655c05ff1639fea0c4a521226f014e451c0`; activation refresh at `9eb719e7f873c15cf6e44bb7de65d0269458fbb8`.

## Direction and selected E1

Turn the existing durable execution infrastructure into a consumer of real admitted narrative campaign operations: opening and admitted-choice continuation. One admitted operation has at most one authoritative logical publication; physical attempts may repeat only under the applicable custody and effect rules. Recovery is independent of the originating HTTP connection. A workflow completion is not itself a scene commit or financial settlement.

**Selected posture:** evolutionary, additive and isolated. Reuse Temporal Runtime, Agent Core and Worker lifecycle, exact-run and bundle custody where suitable. Preserve existing workloads, queues, histories, legacy routes and proven mechanisms. Investigate physical composition before selecting package placement, queue/profile evolution or an additional process; no default new service or orchestration engine.

**Selected E1:** independent provider-free execution spine, real PostgreSQL and native Temporal, maintained transaction-backed opening/continuation fixture; actual D04/D02/D05 and typed Core composition intentionally excluded and gated as a successor. New private custody workspace, managed outbox, exact native binding and result custody. See COMPONENT/SCHEMA/PROOF; no real product profile, API or funded binding.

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
- [DEFENSE](DEFENSE.md): author self-defense, local qualification and focused H01–H03 corrections.
- [Committee pass 01](committee/pass-01.md): original independent verdict, REVISE AND RE-DEFEND at `443beb71fb4599d5dc27e1e5d94a76150f0f714b`; [corrective specimen](specimens/committee-corrections.py) (abstract, not native proof).
- [Committee pass 02](committee/pass-02.md): independent DEFENDED at `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`; [owner acceptance](OWNER-ACCEPTANCE.md).
- Canonical starting points: [execution and delivery](../../../../docs/technical/platform/execution-and-delivery.md), [Agent Core](../../../../docs/technical/platform/agent-core.md), [Agent Worker](../../../../docs/technical/platform/agent-worker.md), [generation and publication](../../../../docs/technical/storyteller/generation-and-publication.md).

**Current checkpoint:** owner-ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`; permanent code-adjacent contracts promoted; [independent readiness pass 03](../../../changes/open/durable-story-execution/committee/readiness-03.md) READY at `410edccc8b91853f9cc0c6ca9bf1a350bc57abae` (0 Critical/0 High/3 retained Medium/1 Low). All nine High findings closed. 16/16 Ready; 01/02 roots, 03–16 dependency-gated. [Construction register](../../../changes/open/durable-story-execution/README.md). A1–A8 NOT RUN; J1–J4 held.

**Next decision:** explicit owner source-construction commission within ratified E1 scope; verify persisted main and actual integration target before dispatch. No further committee cycle required for identified findings.

**Next review trigger:** source joins and required assigned proof receipts; stop affected scope for material contradiction. Final component acceptance requires separately authorized actual SQL/native qualification. No live or funded operation authorized.
