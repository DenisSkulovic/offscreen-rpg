# Library and Workbench E1 | proposed construction batch

**Standing:** Architecture owner-ratified `569841a32c7db72fb5f033e7d5916f56961b9d35`; canonical promotion `772659577d5bba58292066afa5f55b396643cf31`; initial [readiness-01](committee/readiness-01.md) PLANNER-BLOCKED (0 Critical, 7 High). Focused [readiness-02](committee/readiness-02.md) READY: H01–H07 closed, 0 Critical, 0 High. Reviewed candidate `2d7886884dd07a0ce4da53d718d4e4934b8538b7` is an ancestor of main `5da8aa5effbf6300b89d554a13b5303d9b5aa82b` (8 commits ahead, 0 behind). The only Library path in that range is `committee/readiness-02.md`. No D02 construction, canonical Library, lockfile, migration registry, DB telemetry or governing-instruction drift. Implementation target `implementation/library-and-workbench` recorded at that main SHA. 12 Changes / 43 task cards preserved. 01 READY; 02–12 READY (dependency-gated). Owner commissioned source construction of 01–03 only. 04–12 are not commissioned. D01 accepted source `c9216b2cd91ca466f033334b61a69f89b960ec99`, DV-A1–A7 PASS. LIB-E1-01 assigned offline proof 37/37 pass. Remaining D02 executable proof, including joint LIB-A1 and native LIB-A2–A8, NOT RUN. [Canonical contract](../../../../packages/domain/library/CONTRACT.md) · [schema](../../../../packages/domain/library/SCHEMA.md).

## Construction graph

| ID | Lasting source outcome | Source predecessors | Cards | Readiness |
| --- | --- | --- | ---: | --- |
| [LIB-E1-01](../../archive/2026-11/other/2026-11-30--lib-e1-01-package-contracts/CHANGE.md) | Three explicit package entry points; portable validated identity/knowledge/Workbench DTOs; exact domain commitments and golden vectors. | none | 4 | Source accepted; joint/native NOT RUN |
| [LIB-E1-02](2026-11-30--lib-e1-02-persistence/CHANGE.md) | Exact 20-table D02 schema, explicit registry identity, additive reviewed migration/journal/snapshot. | 01 | 4 | READY (DG); commissioned after 01 |
| [LIB-E1-03](2026-11-30--lib-e1-03-transaction-custody/CHANGE.md) | Mandatory authority ABI, registered managed policies, exact budget and scope binding, bounded permit/recovery transitions. | 01, 02 | 4 | READY (DG); commissioned after 01 and 02 |
| [LIB-E1-04](2026-11-30--lib-e1-04-reference-releases/CHANGE.md) | Trusted authored genesis/successor/revocation with durable scoped preparation and admission. | 03 | 4 | READY (DG); not commissioned |
| [LIB-E1-05](2026-11-30--lib-e1-05-opening-admission/CHANGE.md) | Durable original opening scope and dual charge; SQL-only verification and one stage per admitted operation. | 03, 04 | 4 | READY (DG); not commissioned |
| [LIB-E1-06](2026-11-30--lib-e1-06-navigation/CHANGE.md) | Bounded list/browse/find/read/compare and private artifact inspection with exact selected membership and post-I/O authorization. | 03, 05 | 4 | READY (DG); not commissioned |
| [LIB-E1-07](2026-11-30--lib-e1-07-workbench-mutation/CHANGE.md) | Exact issued invocation, original pending custody, private versions/pointers and monotonic fencing. | 03, 05, 06 | 4 | READY (DG); not commissioned |
| [LIB-E1-08](2026-11-30--lib-e1-08-seal/CHANGE.md) | Body-bound sealed exact selected candidates and evidence, no scratch or later edit. | 07 | 2 | READY (DG); not commissioned |
| [LIB-E1-09](2026-11-30--lib-e1-09-prepared-adoption/CHANGE.md) | One reserved passage/root preparation and transaction-local sparse root/adoption writes with exact result binding. | 05, 07, 08 | 3 | READY (DG); not commissioned |
| [LIB-E1-10](2026-11-30--lib-e1-10-fixture-authority/CHANGE.md) | Test-only bounded authoritative tables, exact intent/invocation/consultation/body/result bindings and atomic selector caller. | 03, 05, 06, 07, 08, 09 | 4 | READY (DG); not commissioned |
| [LIB-E1-11](2026-11-30--lib-e1-11-joint-offline/CHANGE.md) | Maintained offline tests on exact joined source with package graph, migration and pure invariant proof. | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10 | 2 | READY (DG); not commissioned |
| [LIB-E1-12](2026-11-30--lib-e1-12-native-harness/CHANGE.md) | Executable owned-target-only SQL/storage/restart and stress proof route for LIB-A2–A8; no live execution commission. | 10, 11 | 4 | READY (DG); not commissioned |

Group target `implementation/library-and-workbench` created from verified main `5da8aa5effbf6300b89d554a13b5303d9b5aa82b`. Owner commissioned 01–03 only. Each Change has own isolated branch/worktree. Serial children within Change. After 03, 04 can proceed independently of other neighboring Designs; local graph is ordered by shared source ownership and fixture dependency, not global sequence. 05–09 are deliberately bounded around shared files/transaction interfaces; no unsafe incomplete source exposed in production. 10–12 assemble fixture, offline proof and maintained native harness. Shared lockfile/registry/journal/DB telemetry serialized across Designs; resolve latest integration before join. No new queue or auto-next commission. No full production runtime or live qualification in construction commission. Native proof and cleanup exact target permission separate.

Read [CONSTRUCTION](CONSTRUCTION.md), [SOURCE-MAP](SOURCE-MAP.md), [PROOF](PROOF.md). Corrected owner contracts: H01 exact ABI/factory/receipt/recovery CONTRACT §5.1; H02 customType C-collation and lossless text SCHEMA §2.2; H03 exact O/Q/C0/OR/B/PR and namespace SCHEMA §4.1; H04 pinned SDK and body inactivity CONSTRUCTION §3.1; H05 fixture singleton-first allocation PROOF §1.1; H06 exact build/compiled route CONSTRUCTION §1.1; H07 owned target/fault/barrier/restart CONSTRUCTION §§5.1–5.2. Exact affected cards and source/proof anchors updated, no independent closure claimed. No architecture reopening; R01–R05 held at actual seams.

## Proof schedule

- 01–09 implement actual D02 package, no consumer activation. Offline tests only at assigned boundaries; SQL/native proof deferred.
- 10 builds private fixture authority and exact compiled route; 11 joins and proves offline source closure/registry/negative contracts.
- 12 constructs maintained native harness. Separate owner/acceptance lead runs LIB-A2–A8 on owned target after source joins and explicit permission, records exact revision, actual results and cleanup. No production qualification or playable milestone inferred.

## Readiness boundary

Reconciled to persisted [readiness-02](committee/readiness-02.md): 01 READY, 02–12 READY (dependency-gated). Original readiness-01 bytes, supported architecture and nonblocking findings stay. This reconciliation is not source acceptance. Installed upstream declarations and exact generated artifacts still must match selected pins at assigned offline checks. No production activation, paid inference, native qualification or uncommissioned successor. No new task or Change.
