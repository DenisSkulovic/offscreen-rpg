# Library and Workbench E1 | proposed construction batch

**Standing:** Architecture owner-ratified `569841a32c7db72fb5f033e7d5916f56961b9d35`; canonical promotion `772659577d5bba58292066afa5f55b396643cf31`; initial [readiness-01](committee/readiness-01.md) PLANNER-BLOCKED (0 Critical, 7 High). Corrected candidate baseline `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`; no affected drift since initial review. 12 Changes / 43 task cards preserved. 04/06/08/11 READY (dependency-gated) per original verdict, consume corrected predecessor interfaces; 01/02/03/05/07/09/10/12 corrected, focused independent re-review pending, not READY or commissioned. D01 accepted source `c9216b2cd91ca466f033334b61a69f89b960ec99`, DV-A1–A7 PASS. D02 all executable proof NOT RUN. [Canonical contract](../../../../packages/domain/library/CONTRACT.md) · [schema](../../../../packages/domain/library/SCHEMA.md).

## Construction graph

| ID | Lasting source outcome | Source predecessors | Cards | Readiness |
| --- | --- | --- | ---: | --- |
| [LIB-E1-01](2026-11-30--lib-e1-01-package-contracts/CHANGE.md) | Three explicit package entry points; portable validated identity/knowledge/Workbench DTOs; exact domain commitments and golden vectors. | none | 4 | Corrected; re-review pending |
| [LIB-E1-02](2026-11-30--lib-e1-02-persistence/CHANGE.md) | Exact 20-table D02 schema, explicit registry identity, additive reviewed migration/journal/snapshot. | 01 | 4 | Corrected; re-review pending |
| [LIB-E1-03](2026-11-30--lib-e1-03-transaction-custody/CHANGE.md) | Mandatory authority ABI, registered managed policies, exact budget and scope binding, bounded permit/recovery transitions. | 01, 02 | 4 | Corrected; re-review pending |
| [LIB-E1-04](2026-11-30--lib-e1-04-reference-releases/CHANGE.md) | Trusted authored genesis/successor/revocation with durable scoped preparation and admission. | 03 | 4 | READY (DG); predecessor correction gates |
| [LIB-E1-05](2026-11-30--lib-e1-05-opening-admission/CHANGE.md) | Durable original opening scope and dual charge; SQL-only verification and one stage per admitted operation. | 03, 04 | 4 | Corrected; re-review pending |
| [LIB-E1-06](2026-11-30--lib-e1-06-navigation/CHANGE.md) | Bounded list/browse/find/read/compare and private artifact inspection with exact selected membership and post-I/O authorization. | 03, 05 | 4 | READY (DG); predecessor correction gates |
| [LIB-E1-07](2026-11-30--lib-e1-07-workbench-mutation/CHANGE.md) | Exact issued invocation, original pending custody, private versions/pointers and monotonic fencing. | 03, 05, 06 | 4 | Corrected; re-review pending |
| [LIB-E1-08](2026-11-30--lib-e1-08-seal/CHANGE.md) | Body-bound sealed exact selected candidates and evidence, no scratch or later edit. | 07 | 2 | READY (DG); predecessor correction gates |
| [LIB-E1-09](2026-11-30--lib-e1-09-prepared-adoption/CHANGE.md) | One reserved passage/root preparation and transaction-local sparse root/adoption writes with exact result binding. | 05, 07, 08 | 3 | Corrected; re-review pending |
| [LIB-E1-10](2026-11-30--lib-e1-10-fixture-authority/CHANGE.md) | Test-only bounded authoritative tables, exact intent/invocation/consultation/body/result bindings and atomic selector caller. | 03, 05, 06, 07, 08, 09 | 4 | Corrected; re-review pending |
| [LIB-E1-11](2026-11-30--lib-e1-11-joint-offline/CHANGE.md) | Maintained offline tests on exact joined source with package graph, migration and pure invariant proof. | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10 | 2 | READY (DG); predecessor correction gates |
| [LIB-E1-12](2026-11-30--lib-e1-12-native-harness/CHANGE.md) | Executable owned-target-only SQL/storage/restart and stress proof route for LIB-A2–A8; no live execution commission. | 10, 11 | 4 | Corrected; re-review pending |

Group target `implementation/library-and-workbench`, only on explicit later commission. Each Change has own isolated branch/worktree. Serial children within Change. After 03, 04 can proceed independently of other neighboring Designs; local graph is ordered by shared source ownership and fixture dependency, not global sequence. 05–09 are deliberately bounded around shared files/transaction interfaces; no unsafe incomplete source exposed in production. 10–12 assemble fixture, offline proof and maintained native harness. Shared lockfile/registry/journal/DB telemetry serialized across Designs; resolve latest integration before join. No new queue or auto-next commission. No full production runtime or live qualification in construction commission. Native proof and cleanup exact target permission separate.

Read [CONSTRUCTION](CONSTRUCTION.md), [SOURCE-MAP](SOURCE-MAP.md), [PROOF](PROOF.md). Corrected owner contracts: H01 exact ABI/factory/receipt/recovery CONTRACT §5.1; H02 customType C-collation and lossless text SCHEMA §2.2; H03 exact O/Q/C0/OR/B/PR and namespace SCHEMA §4.1; H04 pinned SDK and body inactivity CONSTRUCTION §3.1; H05 fixture singleton-first allocation PROOF §1.1; H06 exact build/compiled route CONSTRUCTION §1.1; H07 owned target/fault/barrier/restart CONSTRUCTION §§5.1–5.2. Exact affected cards and source/proof anchors updated, no independent closure claimed. No architecture reopening; R01–R05 held at actual seams.

## Proof schedule

- 01–09 implement actual D02 package, no consumer activation. Offline tests only at assigned boundaries; SQL/native proof deferred.
- 10 builds private fixture authority and exact compiled route; 11 joins and proves offline source closure/registry/negative contracts.
- 12 constructs maintained native harness. Separate owner/acceptance lead runs LIB-A2–A8 on owned target after source joins and explicit permission, records exact revision, actual results and cleanup. No production qualification or playable milestone inferred.

## Readiness boundary

Corrected author candidate for focused readiness-02 on H01–H07, affected consumers and source drift only. Preserve original readiness-01 bytes, four dependency-gated dispositions and all supported architecture and nonblocking findings. No source construction, paid call, live DB/cluster operation or native proof authorized. Installed upstream declarations and exact generated artifacts still must match selected pins at assigned offline checks; no such tests run in planning. Recheck actual integration HEAD and uncommitted/shared work locally. No new task/Change or global selection.
